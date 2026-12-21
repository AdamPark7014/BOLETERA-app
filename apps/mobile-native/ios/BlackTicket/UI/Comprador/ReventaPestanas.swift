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
                            linea(icono: "calendar", color: BtAccion.marca, texto: Formato.fechaHoraDelEvento(anuncio.empiezaEn, zonaId: anuncio.zonaHorariaId), cifras: true)
                        }
                        if let lugar = anuncio.lugar, !lugar.isEmpty {
                            linea(icono: "mappin.and.ellipse", color: BtAccion.marca, texto: lugar, cifras: false)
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
                    Insignia(texto: "Reventa oficial · Verificado · QR nuevo al comprar", color: BtAccion.exito)
                    Spacer(minLength: 0)
                    IconoBT("chevron.right", tam: 14)
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(BtAccion.marca)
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
            IconoBT(icono, tam: 22).foregroundStyle(color)
            Text(texto)
                .font(cifras ? Tipografia.cifra(13, .regular) : Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                // Dos renglones: «sáb 12 dic · 9:00 p. m. · hora de Cancún» no se corta con puntos suspensivos.
                .lineLimit(grande ? nil : 2)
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
                IconoCuadro(sistema: "ticket.fill", color: BtAccion.marca, lado: 40)
                VStack(alignment: .leading, spacing: 3) {
                    Text(vendible.evento)
                        .font(Tipografia.texto(16, .bold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                    if Formato.fecha(vendible.empiezaEn) != nil {
                        Text(Formato.fechaHoraDelEvento(vendible.empiezaEn, zonaId: vendible.zonaHorariaId))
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
            BotonSecundario(titulo: "Poner en venta", icono: "tag.fill", color: BtAccion.marca, alto: 48, tamano: 15, accion: accion)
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
    /// La tarjeta y sus piezas en sistema v4 (teléfono vertical).
    var v4 = false

    @State private var texto = ""
    @State private var editando = false
    @State private var intentado = false
    @State private var fallo: String?
    @State private var recienGuardada = false

    var body: some View {
        VStack(alignment: .leading, spacing: v4 ? V4Espacio.s4 : 12) {
            encabezado
            estado
            if recienGuardada {
                if v4 {
                    V4PagoAviso(texto: "CLABE guardada para tus depósitos de reventa.", tono: .info)
                } else {
                    BannerAviso(texto: "CLABE guardada para tus depósitos de reventa.", tipo: .exito)
                }
            }
        }
        .tarjetaSegun(v4: v4)
        .onChange(of: texto) { _, nuevo in
            let limpio = String(CompradorBoletosLogica.clabeLimpia(nuevo).prefix(18))
            if limpio != nuevo { texto = limpio }
        }
    }

    @ViewBuilder
    private var encabezado: some View {
        if v4 {
            let c: V4Colores = piel.v4
            HStack(spacing: V4Espacio.s3) {
                V4IconoDeAccion(clave: "clabe", glifo: "bank", color: V4Oro.c600, lado: 56)
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text("CLABE para depósito")
                        .v4(.cifraS)
                        .foregroundStyle(c.tx)
                        .accessibilityAddTraits(.isHeader)
                    Text("La usamos solo para depositarte lo de tus ventas.")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        } else {
            HStack(spacing: 12) {
                IconoCuadro(sistema: "dollarsign.circle.fill", color: BtAccion.marca, lado: 40)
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
            if v4 {
                V4PagoAviso(texto: mensaje, tono: .error)
                V4Boton(titulo: "Reintentar", estilo: .texto, alto: V4Espacio.toque) {
                    Task { await modelo.cargarClabe(comprador: sesion.comprador) }
                }
            } else {
                BannerAviso(texto: mensaje, tipo: .error)
                BotonTexto(titulo: "Reintentar") {
                    Task { await modelo.cargarClabe(comprador: sesion.comprador) }
                }
            }
        case .guardada(let enmascarada):
            if editando {
                formulario
            } else {
                resumen(enmascarada)
            }
        case .faltante:
            if v4 {
                V4PagoAviso(
                    texto: "Aún no guardas tu CLABE. La necesitas para recibir el pago cuando se venda un boleto tuyo.",
                    tono: .aviso
                )
            } else {
                BannerAviso(
                    texto: "Aún no guardas tu CLABE. La necesitas para recibir el pago cuando se venda un boleto tuyo.",
                    tipo: .aviso
                )
            }
            formulario
        }
    }

    @ViewBuilder
    private func resumen(_ enmascarada: String) -> some View {
        if v4 {
            let c: V4Colores = piel.v4
            HStack(spacing: V4Espacio.s3) {
                V4Glifo("check-circle", .relleno, tam: 24).foregroundStyle(c.ok)
                Text(enmascarada)
                    .font(V4Rol.mono.font)
                    .foregroundStyle(c.tx)
                Spacer(minLength: V4Espacio.s2)
                Button {
                    recienGuardada = false
                    editando = true
                } label: {
                    Text("Cambiar")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .padding(.horizontal, V4Espacio.s3)
                        .frame(minHeight: V4Espacio.toqueMinimo)
                        .contentShape(Rectangle())
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
            }
            .accessibilityElement(children: .combine)
        } else {
            HStack(spacing: 10) {
                IconoBT("checkmark.circle.fill", tam: 22).foregroundStyle(piel.exito)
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
            if v4 {
                V4PagoAviso(texto: fallo, tono: .error)
            } else {
                BannerAviso(texto: fallo, tipo: .error)
            }
        }
        if v4 {
            V4Boton(titulo: "Guardar CLABE", glifo: "check-circle", cargando: modelo.guardandoClabe) {
                tocarGuardar()
            }
            .disabled(modelo.guardandoClabe)
        } else {
            BotonPrincipal(titulo: "Guardar CLABE", icono: "checkmark.circle.fill", cargando: modelo.guardandoClabe, alto: 48, tamano: 16) {
                tocarGuardar()
            }
            .disabled(modelo.guardandoClabe)
        }
        if case .guardada = modelo.clabe {
            if v4 {
                V4Boton(titulo: "Cancelar", estilo: .texto, alto: V4Espacio.toque) {
                    editando = false
                    intentado = false
                    fallo = nil
                    texto = ""
                }
                .disabled(modelo.guardandoClabe)
            } else {
                BotonTexto(titulo: "Cancelar", color: piel.tintaSuave) {
                    editando = false
                    intentado = false
                    fallo = nil
                    texto = ""
                }
                .disabled(modelo.guardandoClabe)
            }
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
                        Text(Formato.fechaHoraDelEvento(venta.empiezaEn, zonaId: venta.zonaHorariaId))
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
                        IconoBT("dollarsign.circle.fill", tam: 22).foregroundStyle(colorDelDeposito)
                        textoDeposito(deposito)
                        textoNeto
                        Spacer(minLength: 0)
                    }
                    VStack(alignment: .leading, spacing: Esp.mini) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            IconoBT("dollarsign.circle.fill", tam: 22).foregroundStyle(colorDelDeposito)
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
        case "ACTIVE": return BtAccion.exito
        case "SOLD": return BtAccion.marca
        default: return BtAccion.aviso
        }
    }

    private var colorDelDeposito: Color {
        (venta.estadoDeposito ?? "").uppercased() == "PAID" ? piel.exito : BtAccion.aviso
    }
}
