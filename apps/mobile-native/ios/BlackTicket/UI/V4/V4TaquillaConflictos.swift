import SwiftUI

// Las dos pantallas de los 409 del cobro de taquilla (21-12-2026): «El total cambió» (hoja) y «Devuelve $X al cliente» (pantalla
// completa). Solo presentación: los textos son los de `TaquillaTextosConflicto` (los mismos de web y Android) y las decisiones las
// toma `TaquillaVenderModelo` / `TaquillaCaja`.

private struct V4AltoDeLaHojaDeTotal: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// «El total cambió»: antes y ahora, y nada se cobra hasta que el cajero confirme. Con la terminal ya cobrada no pide cobrar todo
/// otra vez: dice cuánto falta y deja cancelar para devolver lo cobrado.
struct V4TaquillaTotalCambio: View {
    @Environment(\.piel) private var piel
    let cambio: TaquillaTotalCambiado
    let confirmar: () -> Void
    let cancelar: () -> Void
    var error: String? = nil

    @State private var altoMedido: CGFloat = 420

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView {
            contenido(c)
                .background(
                    GeometryReader { (g: GeometryProxy) in
                        Color.clear.preference(key: V4AltoDeLaHojaDeTotal.self, value: g.size.height)
                    }
                )
        }
        .scrollBounceBehavior(.basedOnSize)
        .onPreferenceChange(V4AltoDeLaHojaDeTotal.self) { (alto: CGFloat) in
            if alto > 0 { altoMedido = alto }
        }
        .background(c.bg.ignoresSafeArea())
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taquilla.cobro.total-cambio")
        .presentationDetents([.height(altoMedido + 40), .large])
        .presentationBackground(c.bg)
        .presentationDragIndicator(.hidden)
        // No se cierra de un deslizamiento: es una decisión con dinero y se responde con uno de los dos botones.
        .interactiveDismissDisabled(true)
    }

    private func contenido(_ c: V4Colores) -> some View {
        let aviso: TaquillaAvisoTotalCambiado = cambio.aviso
        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(V4Taq.texto(22, .semibold))
                    .foregroundStyle(c.warn)
                    .accessibilityHidden(true)
                Text(aviso.titulo)
                    .font(V4Taq.titulo(26))
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
            }
            if cambio.forma == .efectivo {
                antesYAhora(aviso, c)
            } else {
                Text(aviso.lineas.joined(separator: " "))
                    .font(V4Taq.texto(19, .semibold))
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("taquilla.cobro.total-cambio.texto")
            }
            if let error {
                Text(error)
                    .font(V4Taq.texto(16, .semibold))
                    .foregroundStyle(c.bad)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("taquilla.cobro.total-cambio.error")
            }
            V4Boton(titulo: aviso.confirmar, estilo: .principal, alto: 56) {
                confirmar()
            }
            .accessibilityIdentifier("taquilla.cobro.total-cambio.confirmar")
            V4Boton(titulo: aviso.cancelar, estilo: .secundario, alto: 56) {
                cancelar()
            }
            .accessibilityIdentifier("taquilla.cobro.total-cambio.cancelar")
        }
        .padding(.horizontal, 20)
        .padding(.top, 28)
        .padding(.bottom, 16)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Efectivo: «Antes $500.00», «Ahora $575.00» (la cifra grande) y la nota de confirmar con el cliente.
    private func antesYAhora(_ aviso: TaquillaAvisoTotalCambiado, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if aviso.lineas.count > 0 {
                Text(aviso.lineas[0])
                    .font(V4Taq.texto(19, .semibold))
                    .foregroundStyle(c.tx2)
                    .strikethrough(true, color: c.tx3)
                    .accessibilityIdentifier("taquilla.cobro.total-cambio.antes")
            }
            if aviso.lineas.count > 1 {
                Text(aviso.lineas[1])
                    .font(V4Taq.cifra(44))
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .accessibilityIdentifier("taquilla.cobro.total-cambio.ahora")
            }
            if aviso.lineas.count > 2 {
                Text(aviso.lineas[2])
                    .font(V4Taq.texto(17))
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)
            }
        }
    }
}

/// «Devuelve $X al cliente»: pantalla completa. La venta NO se vendió: ni boletos, ni impresión, ni «vendido». En efectivo sale
/// con «Ya lo devolví»; si hubo terminal, con «Marcar devuelto» (con la referencia de la devolución; sin ella, motivo y PIN de
/// gerente) o «Lo resuelve el gerente». Cerrar la app no la quita (`TaquillaCaja.devoluciones` se guarda en el teléfono) y sale en el Corte.
struct V4TaquillaDevolver: View {
    @Environment(\.piel) private var piel
    let devolucion: TaquillaDevolucion
    /// Con la referencia tecleada y lo que se contestó del cajón, ¿hacen falta motivo y PIN de gerente?
    var pidePin: (String, Bool?) -> Bool = { _, _ in false }
    /// ¿Hay que preguntar cómo se devuelve lo de tarjeta?
    var preguntaComo: Bool = false
    /// Efectivo de una venta rechazada que se devuelve sin motivo ni PIN: «Ya devolví $X».
    var unToque: Bool = false
    /// Referencia de la devolución, referencia de la terminal, motivo, PIN, lo del cajón, el monto tecleado y, sin reparto
    /// conocido, cuánto fue en efectivo y a la tarjeta. Devuelve por qué no se pudo; `nil` = marcada.
    let yaLoDevolvi: (String, String, String, String, Bool?, Double?, (efectivo: Double, tarjeta: Double)?) async -> String?
    var paraElGerente: (() -> Void)? = nil
    /// Sin señal: qué pasará con esta devolución.
    var avisoSinSenal: (String, Bool?) -> String? = { _, _ in nil }

    @State private var referencia = ""
    @State private var referenciaTerminal = ""
    @State private var motivo = ""
    @State private var pin = ""
    /// Lo que contestó el cajero; `nil` = todavía no (se parte de lo guardado).
    @State private var cajonElegido: Bool?
    @State private var montoEscrito = ""
    @State private var enEfectivo = ""
    @State private var aTarjeta = ""
    @State private var fallo: String?
    @State private var enviando = false
    /// Recién salida, los botones no hacen nada: un toque sin querer no cierra una devolución.
    @State private var abiertaEn: TimeInterval = ProcessInfo.processInfo.systemUptime

    var body: some View {
        let c: V4Colores = piel.v4
        let t: TaquillaPantallaDevolver = TaquillaTextosConflicto.pantallaDevolver(devolucion)
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Image(systemName: "arrow.uturn.backward.circle.fill")
                        .font(V4Taq.fijo(48))
                        .foregroundStyle(c.bad)
                        .accessibilityHidden(true)
                    Text(titulo(t))
                        .font(V4Taq.titulo(34))
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("taquilla.devolver.titulo")
                    if devolucion.funcion != nil || devolucion.lugares != nil {
                        VStack(alignment: .leading, spacing: 2) {
                            if let funcion = devolucion.funcion {
                                Text(funcion).font(V4Taq.texto(16)).foregroundStyle(c.tx2)
                            }
                            if let lugares = devolucion.lugares {
                                Text(lugares).font(V4Taq.texto(17, .semibold)).foregroundStyle(c.tx)
                            }
                        }
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityElement(children: .combine)
                    }
                    Text(devolucion.explicacion(porOmision: t.introduccion))
                        .font(V4Taq.texto(19))
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                    if let folio = t.folio {
                        Text(folio)
                            .font(V4Taq.texto(17, .semibold))
                            .foregroundStyle(c.tx3)
                            .accessibilityIdentifier("taquilla.devolver.folio")
                    }
                    if !t.lineas.isEmpty {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(0..<t.lineas.count, id: \.self) { (i: Int) in
                                if i > 0 {
                                    Rectangle().fill(c.line).frame(height: 1)
                                }
                                HStack(spacing: 12) {
                                    Image(systemName: t.lineas[i].hasPrefix("Tarjeta") ? "creditcard.fill" : "banknote.fill")
                                        .font(V4Taq.texto(20, .semibold))
                                        .foregroundStyle(c.tx2)
                                        .frame(width: 28)
                                        .accessibilityHidden(true)
                                    Text(t.lineas[i])
                                        .font(V4Taq.texto(19, .semibold))
                                        .foregroundStyle(c.tx)
                                        .fixedSize(horizontal: false, vertical: true)
                                    Spacer(minLength: 0)
                                }
                                .padding(.vertical, 16)
                                .padding(.horizontal, 16)
                            }
                        }
                        .background(c.card, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(c.line, lineWidth: 1))
                        .accessibilityElement(children: .combine)
                        .accessibilityIdentifier("taquilla.devolver.reparto")
                    }
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: "nosign")
                            .font(V4Taq.texto(20, .semibold))
                            .foregroundStyle(c.bad)
                            .accessibilityHidden(true)
                        Text(t.advertencia)
                            .font(V4Taq.texto(18, .semibold))
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(c.badBg, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("taquilla.devolver.advertencia")
                    if enTerminal || motivoDelApi || preguntaComo || devolucion.montoPorConfirmar == true
                        || devolucion.seReparteAMano || pidePin(referencia, delCajon) {
                        campos
                    }
                    TaquillaMarcaDeFin()
                }
                .padding(.horizontal, 20)
                .padding(.top, 36)
                .padding(.bottom, 24)
                .frame(maxWidth: 640, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
            .desplazaAlAbrirElTeclado(proxy)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 0) {
                Rectangle().fill(c.line).frame(height: 1)
                VStack(spacing: 8) {
                    if let aviso = avisoSinSenal(referencia, delCajon) {
                        Text(aviso)
                            .font(V4Taq.texto(16))
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("taquilla.devolver.sin-senal")
                    }
                    if let fallo {
                        Text(fallo)
                            .font(V4Taq.texto(16, .semibold))
                            .foregroundStyle(c.bad)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("taquilla.devolver.fallo")
                    }
                    V4Boton(titulo: boton(t), estilo: .principal, alto: 64) {
                        conGracia { marcar() }
                    }
                    .disabled(enviando || !puedeMarcar)
                    .accessibilityIdentifier("taquilla.devolver.listo")
                    if let paraElGerente, enTerminal || pidePin(referencia, delCajon) {
                        V4Boton(titulo: "Lo resuelve el gerente", estilo: .secundario, alto: 56) {
                            conGracia { paraElGerente() }
                        }
                        .disabled(enviando)
                        .accessibilityIdentifier("taquilla.devolver.gerente")
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 14)
                .padding(.bottom, 12)
                .frame(maxWidth: 640)
                .letraAcotada()
            }
            .frame(maxWidth: .infinity)
            .background(c.bg)
        }
        .background(c.bg.ignoresSafeArea())
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taquilla.devolver")
    }

    /// El título en pantalla de un cobro sin boletos (maqueta del 26-12-2026).
    private func titulo(_ t: TaquillaPantallaDevolver) -> String {
        if devolucion.origen != .cobradoSinBoleto { return t.titulo }
        let cifra: String = devolucion.montoPorConfirmar == true ? "(monto por confirmar)" : Formato.moneda(devolucion.monto)
        return "Cobrado sin boleto: por devolver " + cifra
    }

    private var delCajon: Bool? { return cajonElegido ?? devolucion.delCajon }

    private var enTerminal: Bool { return devolucion.enTerminal && !unToque }
    /// En efectivo de una venta del API y sin toque: también se pide el motivo.
    private var motivoDelApi: Bool { return !unToque && devolucion.origen == .servidor }

    private func boton(_ t: TaquillaPantallaDevolver) -> String {
        if unToque { return CobroConTerminal.botonYaDevolvi(Formato.moneda(devolucion.monto)) }
        return enTerminal ? "Marcar devuelto" : t.boton
    }

    private var tecleado: Double? { return CobroConTerminal.montoTecleado(montoEscrito) }

    /// A lo que queda solo en efectivo no le toca la terminal.
    private var soloEfectivo: Bool {
        return !devolucion.seReparteAMano && devolucion.montoPorConfirmar != true
            && devolucion.efectivo > 0.004 && devolucion.tarjeta <= 0.004
    }

    /// En efectivo del cajón no se usa la terminal.
    private var aLaTarjeta: Bool {
        return devolucion.enTerminal && !(preguntaComo && delCajon == true) && !soloEfectivo
    }

    /// Con lo que cuadra el reparto que escriba el gerente; con el monto por confirmar no hay total.
    private var totalCobrado: Double? {
        return devolucion.montoPorConfirmar == true ? nil : (devolucion.montoDeLaVenta ?? devolucion.monto)
    }

    private var parteEfectivo: Double? { return CobroConTerminal.parteTecleada(enEfectivo) }
    private var parteTarjeta: Double? { return CobroConTerminal.parteTecleada(aTarjeta) }

    private var cuadra: Bool {
        return !devolucion.seReparteAMano
            || CobroConTerminal.repartoCuadra(parteEfectivo, parteTarjeta, total: totalCobrado)
    }

    private var reparto: (efectivo: Double, tarjeta: Double)? {
        guard devolucion.seReparteAMano, let e = parteEfectivo, let t = parteTarjeta else { return nil }
        return (efectivo: e, tarjeta: t)
    }

    private var puedeMarcar: Bool {
        if !cuadra { return false }
        if preguntaComo && delCajon == nil { return false }
        if devolucion.montoPorConfirmar == true && !devolucion.seReparteAMano && tecleado == nil { return false }
        if unToque { return true }
        return devolucion.puedeMarcarDevuelta(
            referencia: referencia, referenciaTerminal: referenciaTerminal, motivo: motivo, pin: pin,
            pidePin: pidePin(referencia, delCajon), delCajon: delCajon
        )
    }

    private func marcar() {
        if enviando { return }
        enviando = true
        fallo = nil
        Task {
            fallo = await yaLoDevolvi(referencia, referenciaTerminal, motivo, pin, delCajon, tecleado, reparto)
            enviando = false
        }
    }

    private func conGracia(_ accion: () -> Void) {
        guard ProcessInfo.processInfo.systemUptime - abiertaEn >= 0.8 else { return }
        accion()
    }

    private var campos: some View {
        let c: V4Colores = piel.v4
        let conPin: Bool = pidePin(referencia, delCajon)
        let sinDeTerminal: Bool = aLaTarjeta && (devolucion.referencia ?? "").isEmpty
        return VStack(alignment: .leading, spacing: 12) {
            if devolucion.montoPorConfirmar == true && !devolucion.seReparteAMano {
                CampoBT(
                    titulo: CobroConTerminal.cuantoDevuelves,
                    texto: Binding<String>(
                        get: { montoEscrito },
                        set: { montoEscrito = String($0.filter { $0.isNumber || $0 == "." || $0 == "," }.prefix(12)) }
                    ),
                    teclado: .decimalPad,
                    corregir: false,
                    tamano: 19
                )
                .accessibilityIdentifier("taquilla.devolver.monto")
                if let venta = devolucion.montoDeLaVenta {
                    Text("Monto de la venta: \(Formato.moneda(venta))").font(V4Taq.texto(16)).foregroundStyle(c.tx2)
                }
                if devolucion.esMasQueLaVenta(tecleado) {
                    Text(CobroConTerminal.masQueLaVenta)
                        .font(V4Taq.texto(16, .semibold))
                        .foregroundStyle(c.bad)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if devolucion.seReparteAMano {
                CampoBT(
                    titulo: CobroConTerminal.cuantoEnEfectivo,
                    texto: soloMonto($enEfectivo),
                    teclado: .decimalPad,
                    corregir: false,
                    tamano: 19
                )
                .accessibilityIdentifier("taquilla.devolver.en-efectivo")
                CampoBT(
                    titulo: CobroConTerminal.cuantoALaTarjeta,
                    texto: soloMonto($aTarjeta),
                    teclado: .decimalPad,
                    corregir: false,
                    tamano: 19
                )
                .accessibilityIdentifier("taquilla.devolver.a-tarjeta")
                if let total = totalCobrado {
                    Text(CobroConTerminal.tienenQueSumar(Formato.moneda(total)))
                        .font(V4Taq.texto(16, .semibold))
                        .foregroundStyle(cuadra ? c.tx2 : c.bad)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if preguntaComo {
                Text(CobroConTerminal.comoSeDevuelve)
                    .font(V4Taq.texto(17, .semibold))
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                V4Boton(titulo: CobroConTerminal.aLaTarjeta, estilo: delCajon == false ? .principal : .secundario, alto: 56) {
                    cajonElegido = false
                }
                .accessibilityAddTraits(delCajon == false ? .isSelected : [])
                .accessibilityIdentifier("taquilla.devolver.a-la-tarjeta")
                V4Boton(
                    titulo: CobroConTerminal.enEfectivoDelCajon, estilo: delCajon == true ? .principal : .secundario, alto: 56
                ) {
                    cajonElegido = true
                }
                .accessibilityAddTraits(delCajon == true ? .isSelected : [])
                .accessibilityIdentifier("taquilla.devolver.del-cajon")
                // La pantalla dice «anula en la terminal»: quien entrega efectivo no debe además anular.
                if delCajon == true {
                    Text(CobroConTerminal.noAnules)
                        .font(V4Taq.texto(16, .semibold))
                        .foregroundStyle(c.bad)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if aLaTarjeta {
                CampoBT(
                    titulo: "Referencia de la devolución",
                    texto: soloLetrasYNumeros($referencia),
                    marcador: "La que imprime la terminal",
                    teclado: .asciiCapable,
                    mayusculas: .characters,
                    corregir: false,
                    tamano: 19
                )
                .accessibilityIdentifier("taquilla.devolver.referencia")
            }
            if sinDeTerminal {
                CampoBT(
                    titulo: CobroConTerminal.campoReferencia,
                    texto: soloLetrasYNumeros($referenciaTerminal),
                    teclado: .asciiCapable,
                    mayusculas: .characters,
                    corregir: false,
                    tamano: 19
                )
                .accessibilityIdentifier("taquilla.devolver.referencia-terminal")
            }
            if conPin || enTerminal || motivoDelApi {
                CampoBT(
                    titulo: conPin || !aLaTarjeta ? "Motivo" : CobroConTerminal.campoMotivo,
                    texto: Binding<String>(get: { motivo }, set: { motivo = String($0.prefix(80)) }),
                    tamano: 19
                )
                .accessibilityIdentifier("taquilla.devolver.motivo")
            }
            if conPin {
                CampoBT(
                    titulo: "PIN de gerente",
                    texto: Binding<String>(get: { pin }, set: { pin = String($0.filter { $0.isNumber }.prefix(8)) }),
                    teclado: .numberPad,
                    corregir: false,
                    segura: true,
                    tamano: 19
                )
                .accessibilityIdentifier("taquilla.devolver.pin")
            }
        }
    }

    private func soloMonto(_ texto: Binding<String>) -> Binding<String> {
        return Binding<String>(
            get: { texto.wrappedValue },
            set: { texto.wrappedValue = String($0.filter { $0.isNumber || $0 == "." || $0 == "," }.prefix(12)) }
        )
    }

    private func soloLetrasYNumeros(_ texto: Binding<String>) -> Binding<String> {
        return Binding<String>(
            get: { texto.wrappedValue },
            set: { texto.wrappedValue = String($0.filter { $0.isLetter || $0.isNumber }.prefix(12)) }
        )
    }
}
