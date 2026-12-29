import CoreImage
import CoreImage.CIFilterBuiltins
import SwiftUI
import UIKit

// T1 / T4: «Dar el boleto». Después de cobrar (y desde «Entregar» para reenviar), el cajero le da al comprador sus boletos:
//   · si la venta tiene un correo de verdad, el servidor ya se los mandó solo (`order.confirmation`): la hoja lo dice;
//   · por WhatsApp o correo con el menú de compartir (`ShareLink`): el recibo con folio, un código por boleto y la liga de la
//     orden en la web, donde el comprador entra con el correo de la compra y ve sus QR;
//   · «Mostrar QR»: la liga de la orden como QR, para que el comprador la abra con la cámara de su teléfono.
//   · «Imprimir»: los boletos en papel, en la impresora térmica del Wi-Fi (`TaquillaImprimirHoja`).

/// Lo que hace falta para dar los boletos de una venta ya cobrada.
struct TaquillaBoletoParaDar: Identifiable, Equatable {
    let orderId: String
    /// `publicId` de la orden (el folio corto).
    let folio: String
    let boletos: Int
    let total: Double
    /// El correo de VERDAD de la venta; `nil` si no se capturó o es el de relleno de la taquilla.
    let correo: String?
    /// El enlace de la compra que ya trajo el cobro (`shareUrl`). `nil` en un reenvío o si el cobro fue una repetición: la hoja
    /// pide uno nuevo al servidor.
    var enlace: String? = nil
    /// `false` cuando no se sabe si la venta tiene correo (el Corte no lo trae y el recibo tampoco): la hoja no dice «sin correo».
    var correoSabido: Bool = true

    var id: String { return orderId }

    /// Lo que se sabe del correo de la venta, para el aviso de la hoja y para el texto que se manda.
    var estadoDelCorreo: TaquillaCompartir.Correo {
        return TaquillaCompartir.Correo(correo, sabido: correoSabido)
    }
}

/// El QR de un texto, sobre placa blanca (los lectores lo piden así, también en Noche).
enum TaquillaQR {
    private static let contexto: CIContext = CIContext()

    /// Imagen del QR de `texto`: módulos de tamaño entero, sin suavizado y zona blanca de 4 módulos.
    static func imagen(_ texto: String, lado: CGFloat = 600) -> UIImage? {
        let filtro = CIFilter.qrCodeGenerator()
        filtro.message = Data(texto.utf8)
        filtro.correctionLevel = "M"
        guard let salida: CIImage = filtro.outputImage else { return nil }
        let modulos: CGFloat = salida.extent.width
        guard modulos > 0 else { return nil }
        let zona: CGFloat = 4
        let factor: CGFloat = max(1, floor(lado / (modulos + 2 * zona)))
        let escalada: CIImage = salida.samplingNearest().transformed(by: CGAffineTransform(scaleX: factor, y: factor))
        guard let base: CGImage = contexto.createCGImage(escalada, from: escalada.extent) else { return nil }
        let margen: CGFloat = zona * factor
        let medida: CGSize = CGSize(width: CGFloat(base.width) + 2 * margen, height: CGFloat(base.height) + 2 * margen)
        let formato: UIGraphicsImageRendererFormat = UIGraphicsImageRendererFormat()
        formato.scale = 1
        formato.opaque = true
        let renderer: UIGraphicsImageRenderer = UIGraphicsImageRenderer(size: medida, format: formato)
        return renderer.image { (ctx: UIGraphicsImageRendererContext) in
            UIColor.white.setFill()
            ctx.fill(CGRect(origin: CGPoint.zero, size: medida))
            ctx.cgContext.interpolationQuality = .none
            UIImage(cgImage: base).draw(in: CGRect(x: margen, y: margen, width: CGFloat(base.width), height: CGFloat(base.height)))
        }
    }
}

@MainActor
struct TaquillaDarBoletoHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let datos: TaquillaBoletoParaDar
    let servicio: TaquillaServicio?
    let terminalId: String?

    @State private var recibo: TaquillaRecibo?
    @State private var cargando = true
    @State private var fallo = false
    @State private var verQr = false
    @State private var imprimiendo = false
    /// La compra del cliente con su token (`…/orders/{folio}?t=…`): la del cobro o una nueva que pide la hoja.
    @State private var liga: URL?
    @State private var pidiendoEnlace = false
    @State private var falloEnlace: String?
    /// El correo que se capturó AQUÍ para una venta que no lo tenía (ahí le llega al comprador el código de 6 dígitos).
    @State private var correoNuevo: String?
    @State private var correoEscrito = ""
    @State private var guardandoCorreo = false
    @State private var falloCorreo: String?
    @FocusState private var campoDeCorreo: Bool

    init(datos: TaquillaBoletoParaDar, servicio: TaquillaServicio?, terminalId: String?) {
        self.datos = datos
        self.servicio = servicio
        self.terminalId = terminalId
        self._liga = State(initialValue: TaquillaCompartir.enlaceValido(datos.enlace))
    }

    /// El texto que se manda: el recibo completo si ya llegó; si no, lo básico (folio, cantidad y total).
    private var textoParaCompartir: String {
        let correo: TaquillaCompartir.Correo = estadoVigente
        if let recibo { return TaquillaCompartir.texto(recibo: recibo, liga: liga, correo: correo) }
        return TaquillaCompartir.textoBreve(
            folio: datos.folio, boletos: datos.boletos, total: datos.total, liga: liga, correo: correo
        )
    }

    var body: some View {
        let colores: BtColores = piel.bt
        ScrollView {
            VStack(alignment: .leading, spacing: BtEspacio.s5) {
                encabezado(colores)
                botonImprimir
                estadoDelCorreo(colores)
                if estadoVigente != .hay { capturaDeCorreo(colores) }
                acciones(colores)
                if verQr { placaQr(colores) }
                pieDelEnlace(colores)
                pieDelRecibo(colores)
            }
            .padding(BtEspacio.margen)
            .frame(maxWidth: 560, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(colores.canvas.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .sheet(isPresented: $imprimiendo) {
            TaquillaImprimirHoja(orderId: datos.orderId, boletos: datos.boletos, servicio: servicio).taquillaHoja(piel)
        }
        .task { await cargarRecibo() }
        .task { await prepararEnlace() }
    }

    // MARK: Piezas

    private func encabezado(_ colores: BtColores) -> some View {
        HStack(alignment: .top, spacing: BtEspacio.s3) {
            VStack(alignment: .leading, spacing: BtEspacio.s1) {
                Text("Dar el boleto")
                    .v4Rol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .accessibilityAddTraits(.isHeader)
                V4Renglones(resumenDeLaVenta)
                    .font(BtLetra.body.v4Font)
                    .foregroundStyle(colores.text2)
                    .accessibilityLabel("\(cantidadDeBoletos), folio \(TaquillaFolio.paraVoz(datos.folio))")
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button {
                cerrar()
            } label: {
                IconoBT("ph_x", tam: 22)
                    .foregroundStyle(colores.text1)
                    .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                    .background(colores.surface3, in: Circle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel("Cerrar")
            .accessibilityIdentifier("taquilla.dar-boleto.cerrar")
        }
    }

    private var cantidadDeBoletos: String { datos.boletos == 1 ? "1 boleto" : "\(datos.boletos) boletos" }

    /// Con letra grande el folio va aparte y en pares de bloques («ORD WTD2 / XE3Y FCH8»), para que no se corte en un guion.
    private var resumenDeLaVenta: [String] {
        if !letraGrande { return [cantidadDeBoletos, "folio \(datos.folio)"] }
        let bloques: [String] = TaquillaFolio.legible(datos.folio).components(separatedBy: TaquillaFolio.espacioFino)
        let pares: [String] = stride(from: 0, to: bloques.count, by: 2).map { (i: Int) -> String in
            bloques[i..<min(i + 2, bloques.count)].joined(separator: "\u{00A0}")
        }
        return [cantidadDeBoletos, "Folio"] + [pares.joined(separator: " ")]
    }

    /// Lo que ya pasó con el correo: enviado, o no hay y se da por otro lado.
    private func estadoDelCorreo(_ colores: BtColores) -> some View {
        HStack(alignment: .top, spacing: BtEspacio.s3) {
            IconoBT(estadoVigente == .hay ? "ph_check_circle" : "ph_info", tam: 22, relleno: estadoVigente == .hay)
                .foregroundStyle(estadoVigente == .hay ? colores.success : colores.text2)
            VStack(alignment: .leading, spacing: BtEspacio.s1) {
                if let nuevo = correoNuevo {
                    Text("Correo guardado: \(nuevo)")
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("Ahí le llega el código de 6 dígitos para ver sus QR cuando abra su compra.")
                        .v4Rol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                } else if let correo = datos.correo {
                    Text("Los boletos salen a \(correo)")
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("El comprador los recibe solo. Si quiere otra copia, mándala aquí abajo.")
                        .v4Rol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                } else if estadoVigente == .sinSaber {
                    Text("Manda el enlace de su compra")
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                    Text(TaquillaCompartir.avisoSinSaberElCorreo)
                        .v4Rol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    Text("Sin correo en esta venta")
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                    // Una línea: el código para ver el QR llega al correo de la compra; sin correo, no hay código.
                    Text(TaquillaCompartir.avisoSinCorreo)
                        .v4Rol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(BtEspacio.s4)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
        .accessibilityElement(children: .combine)
    }

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    /// Lo que se sabe del correo ahora: el de la venta o el que se acaba de guardar aquí.
    private var estadoVigente: TaquillaCompartir.Correo {
        return correoNuevo != nil ? .hay : datos.estadoDelCorreo
    }

    /// Pide el correo del comprador cuando la venta no lo tiene (o no se sabe): se guarda en la orden y ahí llega el código de 6
    /// dígitos del QR. Es opcional: sin él se puede mandar el enlace igual.
    private func capturaDeCorreo(_ colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s2) {
            Text(estadoVigente == .sinSaber ? "¿Su compra no tiene correo?" : "Pídele su correo")
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
            // Con letra grande «Guardar» no cabe junto al campo: baja y ocupa todo el ancho.
            let fila = letraGrande
                ? AnyLayout(VStackLayout(spacing: BtEspacio.s2))
                : AnyLayout(HStackLayout(spacing: BtEspacio.s2))
            fila {
                TextField("", text: $correoEscrito, prompt: Text(verbatim: "correo@ejemplo.com").foregroundColor(colores.text2))
                    .font(BtLetra.body.v4Font)
                    .foregroundStyle(colores.text1)
                    .keyboardType(.emailAddress)
                    .textContentType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
                    .submitLabel(.done)
                    .focused($campoDeCorreo)
                    .onSubmit { Task { await guardarCorreo() } }
                    .padding(.horizontal, BtEspacio.s3)
                    .frame(minHeight: BtTamano.campo)
                    .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
                            .stroke(falloCorreo == nil ? colores.hairline : colores.danger, lineWidth: 1)
                    )
                    .accessibilityLabel("Correo del comprador")
                    .accessibilityIdentifier("taquilla.dar-boleto.correo")
                TaquillaEntregarBoton(
                    titulo: "Guardar", icono: nil, tipo: .tonal, cargando: guardandoCorreo
                ) {
                    Task { await guardarCorreo() }
                }
                .frame(maxWidth: letraGrande ? .infinity : 140)
                .disabled(!TaquillaComprador.correoValido(correoEscrito.trimmingCharacters(in: .whitespacesAndNewlines)))
                .accessibilityIdentifier("taquilla.dar-boleto.guardar-correo")
            }
            if let falloCorreo {
                Text(falloCorreo)
                    .v4Rol(BtLetra.callout)
                    .foregroundStyle(colores.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// Va arriba para que se vea al abrir la hoja: al final quedaba escondido.
    private var botonImprimir: some View {
        Button {
            imprimiendo = true
        } label: {
            BtPildora(
                titulo: "Imprimir", icono: "ph_ticket",
                tipo: .secundario, alto: BtTamano.botonQuiosco, expandida: true
            )
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Imprimir los boletos")
        .accessibilityIdentifier("taquilla.dar-boleto.imprimir")
    }

    private func acciones(_ colores: BtColores) -> some View {
        VStack(spacing: BtEspacio.s3) {
            ShareLink(
                item: textoParaCompartir,
                subject: Text(TaquillaCompartir.asunto(funcion: recibo?.funcion ?? ""))
            ) {
                BtPildora(
                    titulo: letraGrande ? "Mandar boletos" : "Mandar por WhatsApp o correo", icono: "ph_export",
                    tipo: .principal, alto: BtTamano.botonQuiosco, expandida: true
                )
            }
            .accessibilityLabel("Mandar por WhatsApp o correo")
            .accessibilityIdentifier("taquilla.dar-boleto.compartir")
            // Sin el enlace de la compra el mensaje no lleva a ningún lado: se espera a que llegue.
            .disabled(liga == nil)
            Button {
                withAnimation(UIAccessibility.isReduceMotionEnabled ? nil : Animation.easeOut(duration: 0.2)) { verQr.toggle() }
            } label: {
                BtPildora(
                    titulo: verQr ? "Ocultar el QR" : "Mostrar el QR", icono: "ph_qr_code",
                    tipo: .secundario, alto: BtTamano.botonQuiosco, expandida: true
                )
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel(verQr ? "Ocultar el QR" : "Mostrar el QR")
            .accessibilityIdentifier("taquilla.dar-boleto.qr")
            .disabled(liga == nil)
        }
    }

    @ViewBuilder
    private func placaQr(_ colores: BtColores) -> some View {
        if let liga, let imagen = TaquillaQR.imagen(liga.absoluteString) {
            VStack(spacing: BtEspacio.s3) {
                Image(uiImage: imagen)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: 280, maxHeight: 280)
                    .padding(BtEspacio.s3)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                    .accessibilityLabel("QR de la orden \(datos.folio)")
                Text(estadoVigente == .hay
                    ? "Que lo escanee con la cámara de su teléfono. Para ver sus QR le llega un código de 6 dígitos a su correo."
                    : "Que lo escanee con la cámara de su teléfono y abra su compra.")
                    .v4Rol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity)
            .transition(.opacity)
        }
    }

    /// El estado del enlace de la compra: pidiéndolo, o por qué no llegó (con «Intentar otra vez»).
    @ViewBuilder
    private func pieDelEnlace(_ colores: BtColores) -> some View {
        if pidiendoEnlace {
            HStack(spacing: BtEspacio.s2) {
                ProgressView().controlSize(.small)
                Text("Preparando el enlace de la compra…")
                    .v4Rol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
            }
        } else if let falloEnlace, liga == nil {
            VStack(alignment: .leading, spacing: BtEspacio.s1) {
                Text(falloEnlace)
                    .v4Rol(BtLetra.callout)
                    .foregroundStyle(colores.warn)
                    .fixedSize(horizontal: false, vertical: true)
                BotonTexto(titulo: "Intentar otra vez") {
                    Task { await prepararEnlace() }
                }
            }
        }
    }

    /// El estado del recibo: trayéndolo, listo o no llegó (se manda lo básico).
    @ViewBuilder
    private func pieDelRecibo(_ colores: BtColores) -> some View {
        if cargando {
            HStack(spacing: BtEspacio.s2) {
                ProgressView().controlSize(.small)
                Text("Trayendo el recibo…")
                    .v4Rol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
            }
        } else if fallo {
            VStack(alignment: .leading, spacing: BtEspacio.s1) {
                Text("No pudimos traer el recibo completo. Se manda el folio y el total.")
                    .v4Rol(BtLetra.callout)
                    .foregroundStyle(colores.warn)
                    .fixedSize(horizontal: false, vertical: true)
                BotonTexto(titulo: "Intentar otra vez") {
                    Task { await cargarRecibo() }
                }
            }
        } else if let recibo {
            Text("Recibo \(recibo.folio) · \(recibo.etiquetaMetodo)")
                .v4Rol(BtLetra.callout)
                .foregroundStyle(colores.text2)
        }
    }

    // MARK: Carga

    /// `PATCH taquilla/orders/:id/buyer`: el correo queda en la compra y ahí llega el código de 6 dígitos.
    private func guardarCorreo() async {
        let limpio: String = correoEscrito.trimmingCharacters(in: .whitespacesAndNewlines)
        if guardandoCorreo || !TaquillaComprador.correoValido(limpio) { return }
        guard let servicio else {
            falloCorreo = "No se pudo guardar el correo."
            return
        }
        guardandoCorreo = true
        falloCorreo = nil
        defer { guardandoCorreo = false }
        do {
            let guardado: String = try await servicio.ponerCorreo(orderId: datos.orderId, correo: limpio)
            correoNuevo = guardado
            correoEscrito = ""
            campoDeCorreo = false
        } catch {
            falloCorreo = TaquillaErrores.aviso(error, porOmision: "No pudimos guardar el correo. Inténtalo otra vez.")
        }
    }

    /// Si el cobro no trajo el enlace (un reenvío desde Entregar o Corte, o un cobro repetido), se pide uno nuevo.
    private func prepararEnlace() async {
        if liga != nil || pidiendoEnlace { return }
        guard let servicio else {
            falloEnlace = "No se pudo preparar el enlace de la compra."
            return
        }
        pidiendoEnlace = true
        falloEnlace = nil
        defer { pidiendoEnlace = false }
        do {
            let nuevo: TaquillaEnlaceOrden = try await servicio.enlaceDeLaOrden(orderId: datos.orderId)
            if let url = TaquillaCompartir.enlaceValido(nuevo.enlace) {
                liga = url
            } else {
                falloEnlace = "El servidor no mandó un enlace válido. Inténtalo otra vez."
            }
        } catch {
            falloEnlace = TaquillaErrores.aviso(error, porOmision: "No pudimos preparar el enlace de la compra.")
        }
    }

    private func cargarRecibo() async {
        guard let servicio else {
            cargando = false
            fallo = true
            return
        }
        cargando = true
        fallo = false
        do {
            recibo = try await servicio.recibo(orderId: datos.orderId, terminalId: terminalId)
        } catch {
            fallo = true
        }
        cargando = false
    }
}

// MARK: Presentarla desde cualquier pantalla

/// `.hojaDarBoleto($pendiente, …)`: presenta la hoja con la piel de la taquilla y la letra de quiosco.
private struct TaquillaHojaDarBoletoModificador: ViewModifier {
    @Environment(\.piel) private var piel
    @Binding var datos: TaquillaBoletoParaDar?
    let servicio: TaquillaServicio?
    let terminalId: String?

    func body(content: Content) -> some View {
        content.sheet(item: $datos) { (item: TaquillaBoletoParaDar) in
            TaquillaDarBoletoHoja(datos: item, servicio: servicio, terminalId: terminalId)
                .taquillaHoja(piel)
        }
    }
}

extension View {
    func hojaDarBoleto(
        _ datos: Binding<TaquillaBoletoParaDar?>, servicio: TaquillaServicio?, terminalId: String?
    ) -> some View {
        modifier(TaquillaHojaDarBoletoModificador(datos: datos, servicio: servicio, terminalId: terminalId))
    }
}
