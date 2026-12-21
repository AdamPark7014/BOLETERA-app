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

/// «Devuelve $X al cliente»: pantalla completa. La venta NO se vendió: ni boletos, ni impresión, ni «vendido». El único botón es
/// «Ya lo devolví». Cerrar la app no la quita (`TaquillaCaja.devoluciones` se guarda en el teléfono).
struct V4TaquillaDevolver: View {
    @Environment(\.piel) private var piel
    let devolucion: TaquillaDevolucion
    let yaLoDevolvi: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let t: TaquillaPantallaDevolver = TaquillaTextosConflicto.pantallaDevolver(devolucion)
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Image(systemName: "arrow.uturn.backward.circle.fill")
                        .font(V4Taq.fijo(48))
                        .foregroundStyle(c.bad)
                        .accessibilityHidden(true)
                    Text(t.titulo)
                        .font(V4Taq.titulo(34))
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("taquilla.devolver.titulo")
                    Text(t.introduccion)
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
                }
                .padding(.horizontal, 20)
                .padding(.top, 36)
                .padding(.bottom, 24)
                .frame(maxWidth: 640, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            VStack(spacing: 0) {
                Rectangle().fill(c.line).frame(height: 1)
                V4Boton(titulo: t.boton, estilo: .principal, alto: 64) {
                    yaLoDevolvi()
                }
                .accessibilityIdentifier("taquilla.devolver.listo")
                .padding(.horizontal, 20)
                .padding(.top, 14)
                .padding(.bottom, 12)
                .frame(maxWidth: 640)
            }
            .frame(maxWidth: .infinity)
            .background(c.bg)
        }
        .background(c.bg.ignoresSafeArea())
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taquilla.devolver")
    }
}
