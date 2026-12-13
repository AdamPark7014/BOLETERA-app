import SwiftUI

// Las piezas de las tres pestañas de Reventa: tarjeta de un anuncio, renglón de un boleto para vender,
// tarjeta de una venta propia y la tarjeta de la CLABE donde se depositan las ventas.

// MARK: Comprar

/// Un boleto a la venta: evento, lugar, precio y la insignia de reventa oficial.
struct ReventaTarjetaAnuncio: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano

    let anuncio: ReventaAnuncio
    let accion: () -> Void

    private var grande: Bool { Adaptable.esLetraGrande(tamano) }

    private var disposicion: AnyLayout {
        CompradorMedidas.filaOColumna(apilar: grande, horizontal: .leading, vertical: .top, espacio: 12)
    }

    var body: some View {
        Button(action: accion) {
            VStack(alignment: .leading, spacing: 10) {
                // Con letra grande el precio pasa debajo del evento: ni el precio ni la fecha se cortan.
                disposicion {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(anuncio.evento ?? "Evento")
                            .font(Tipografia.texto(17, .bold))
                            .foregroundStyle(piel.tinta)
                            .multilineTextAlignment(.leading)
                            .lineLimit(grande ? nil : 2)
                            .fixedSize(horizontal: false, vertical: true)
                        if Formato.fecha(anuncio.empiezaEn) != nil {
                            linea(icono: "calendar", color: ColorModulo.azul, texto: Formato.fechaHora(anuncio.empiezaEn), cifras: true)
                        }
                        if let lugar = anuncio.lugar, !lugar.isEmpty {
                            linea(icono: "mappin.and.ellipse", color: ColorModulo.coral, texto: lugar, cifras: false)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: grande ? .leading : .trailing, spacing: 2) {
                        Text(Formato.precio(anuncio.precio))
                            .font(Tipografia.cifra(22, .heavy))
                            .foregroundStyle(piel.tinta)
                        if let original = anuncio.precioOriginal, original > 0 {
                            Text("Original \(Formato.precio(original))")
                                .font(Tipografia.cifra(12, .regular))
                                .foregroundStyle(piel.tintaSuave)
                        }
                    }
                }
                HStack(spacing: 8) {
                    Insignia(texto: "Reventa oficial · Verificado · QR nuevo al comprar", color: ColorModulo.verde)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(ColorModulo.verde)
                }
            }
            .tarjeta(piel)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre la compra de este boleto")
    }

    private func linea(icono: String, color: Color, texto: String, cifras: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: icono).foregroundStyle(color)
            Text(texto)
                .font(cifras ? Tipografia.cifra(13, .regular) : Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(grande ? nil : 1)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: Vender

/// Un boleto propio con su botón «Poner en venta».
struct ReventaFilaVendible: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano

    let vendible: ReventaVendible
    let accion: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 12) {
                IconoCuadro(sistema: "ticket.fill", color: ColorModulo.oro, lado: 40)
                VStack(alignment: .leading, spacing: 3) {
                    Text(vendible.evento)
                        .font(Tipografia.texto(16, .bold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                    if Formato.fecha(vendible.empiezaEn) != nil {
                        Text(Formato.fechaHora(vendible.empiezaEn))
                            .font(Tipografia.cifra(13, .regular))
                            .foregroundStyle(piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text(vendible.ubicacion)
                        .font(Tipografia.cifra(13, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            BotonSecundario(titulo: "Poner en venta", icono: "tag.fill", color: ColorModulo.verde, alto: 48, tamano: 15, accion: accion)
        }
        .tarjeta(piel)
        .accessibilityElement(children: .contain)
    }
}

/// La CLABE donde se depositan las ventas: guardarla, cambiarla y avisar si falta.
@MainActor
struct ReventaClabeTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion

    let modelo: ReventaModelo

    @State private var texto = ""
    @State private var editando = false
    @State private var intentado = false
    @State private var fallo: String?
    @State private var recienGuardada = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            encabezado
            estado
            if recienGuardada {
                BannerAviso(texto: "CLABE guardada para tus depósitos de reventa.", tipo: .exito)
            }
        }
        .tarjeta(piel)
        .onChange(of: texto) { _, nuevo in
            let limpio = String(CompradorBoletosLogica.clabeLimpia(nuevo).prefix(18))
            if limpio != nuevo { texto = limpio }
        }
    }

    private var encabezado: some View {
        HStack(spacing: 12) {
            IconoCuadro(sistema: "dollarsign.circle.fill", color: ColorModulo.verde, lado: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text("CLABE para depósito")
                    .font(Tipografia.texto(17, .bold))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text("La usamos solo para depositarte lo de tus ventas.")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private var estado: some View {
        switch modelo.clabe {
        case .cargando:
            HStack(spacing: 10) {
                ProgressView().tint(piel.acento)
                Text("Revisando tu CLABE…")
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
            }
        case .fallo(let mensaje):
            BannerAviso(texto: mensaje, tipo: .error)
            BotonTexto(titulo: "Reintentar") {
                Task { await modelo.cargarClabe(comprador: sesion.comprador) }
            }
        case .guardada(let enmascarada):
            if editando {
                formulario
            } else {
                resumen(enmascarada)
            }
        case .faltante:
            BannerAviso(
                texto: "Aún no guardas tu CLABE. La necesitas para recibir el pago cuando se venda un boleto tuyo.",
                tipo: .aviso
            )
            formulario
        }
    }

    private func resumen(_ enmascarada: String) -> some View {
        HStack(spacing: 10) {
            Image(systemName: "checkmark.circle.fill").foregroundStyle(piel.exito)
            Text(enmascarada)
                .font(Tipografia.codigo(17))
                .foregroundStyle(piel.tinta)
            Spacer(minLength: 8)
            BotonTexto(titulo: "Cambiar") {
                recienGuardada = false
                editando = true
            }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var formulario: some View {
        CampoBT(
            titulo: "CLABE de 18 dígitos",
            texto: $texto,
            marcador: "000000000000000000",
            teclado: .numberPad,
            mayusculas: .never,
            corregir: false,
            error: errorClabe
        )
        if let fallo {
            BannerAviso(texto: fallo, tipo: .error)
        }
        BotonPrincipal(titulo: "Guardar CLABE", icono: "checkmark.circle.fill", cargando: modelo.guardandoClabe, alto: 48, tamano: 16) {
            tocarGuardar()
        }
        .disabled(modelo.guardandoClabe)
        if case .guardada = modelo.clabe {
            BotonTexto(titulo: "Cancelar", color: piel.tintaSuave) {
                editando = false
                intentado = false
                fallo = nil
                texto = ""
            }
            .disabled(modelo.guardandoClabe)
        }
    }

    private var errorClabe: String? {
        let limpia = CompradorBoletosLogica.clabeLimpia(texto)
        guard intentado || limpia.count == 18 else { return nil }
        if limpia.isEmpty { return "Escribe tu CLABE de 18 dígitos." }
        return CompradorBoletosLogica.mensajeClabe(limpia)
    }

    private func tocarGuardar() {
        guard !modelo.guardandoClabe else { return }
        intentado = true
        guard CompradorBoletosLogica.clabeValida(texto) else {
            Haptica.aviso()
            return
        }
        Task {
            let problema: String? = await modelo.guardarClabe(comprador: sesion.comprador, texto: texto)
            fallo = problema
            if problema != nil {
                Haptica.error()
            } else if case .guardada = modelo.clabe {
                Haptica.exito()
                texto = ""
                intentado = false
                editando = false
                recienGuardada = true
            }
        }
    }
}

// MARK: Mis ventas

/// Una venta propia: evento, precio, estado del anuncio y estado del depósito.
struct ReventaTarjetaVenta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano

    let venta: ReventaMiVenta
    var quitando = false
    var alQuitar: () -> Void = {}

    private var grande: Bool { Adaptable.esLetraGrande(tamano) }

    private var disposicion: AnyLayout {
        CompradorMedidas.filaOColumna(apilar: grande, horizontal: .leading, vertical: .top, espacio: 12)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            // Con letra grande el precio y el estado pasan debajo del evento.
            disposicion {
                VStack(alignment: .leading, spacing: 4) {
                    Text(venta.evento ?? "Evento")
                        .font(Tipografia.texto(16, .bold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(grande ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                    if Formato.fecha(venta.empiezaEn) != nil {
                        Text(Formato.fechaHora(venta.empiezaEn))
                            .font(Tipografia.cifra(13, .regular))
                            .foregroundStyle(piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let lugar = venta.lugar, !lugar.isEmpty {
                        Text(lugar)
                            .font(Tipografia.texto(13, .semibold))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(grande ? nil : 2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: grande ? .leading : .trailing, spacing: 6) {
                    Text(Formato.precio(venta.precio))
                        .font(Tipografia.cifra(20, .heavy))
                        .foregroundStyle(piel.tinta)
                    Insignia(texto: CompradorBoletosLogica.etiquetaEstadoVenta(venta.estado), color: colorDelEstado)
                }
            }
            if let deposito = CompradorBoletosLogica.etiquetaDeposito(venta.estadoDeposito) {
                // Depósito y «Recibes $…» en una línea; si la letra es grande y no caben, uno debajo del otro.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) {
                        Image(systemName: "dollarsign.circle.fill").foregroundStyle(colorDelDeposito)
                        textoDeposito(deposito)
                        textoNeto
                        Spacer(minLength: 0)
                    }
                    VStack(alignment: .leading, spacing: Esp.mini) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Image(systemName: "dollarsign.circle.fill").foregroundStyle(colorDelDeposito)
                            textoDeposito(deposito)
                        }
                        textoNeto
                    }
                }
                .accessibilityElement(children: .combine)
            }
            if venta.estaActiva {
                BotonSecundario(
                    titulo: quitando ? "Quitando…" : "Quitar anuncio",
                    icono: "xmark.circle.fill",
                    color: piel.peligro,
                    alto: 46,
                    tamano: 15,
                    accion: alQuitar
                )
                .disabled(quitando)
            }
        }
        .tarjeta(piel)
        .accessibilityElement(children: .contain)
    }

    private func textoDeposito(_ deposito: String) -> some View {
        Text(deposito)
            .font(Tipografia.texto(14, .semibold))
            .foregroundStyle(piel.tinta)
            .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private var textoNeto: some View {
        if let neto = venta.neto {
            Text("· Recibes \(Formato.precio(neto))")
                .font(Tipografia.cifra(14, .regular))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var colorDelEstado: Color {
        switch venta.estado.uppercased() {
        case "ACTIVE": return ColorModulo.verde
        case "SOLD": return ColorModulo.azul
        default: return ColorModulo.ambar
        }
    }

    private var colorDelDeposito: Color {
        (venta.estadoDeposito ?? "").uppercased() == "PAID" ? piel.exito : ColorModulo.ambar
    }
}
