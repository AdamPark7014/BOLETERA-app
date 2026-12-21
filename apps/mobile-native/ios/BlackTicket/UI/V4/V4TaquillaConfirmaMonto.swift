import SwiftUI

/// «¿La terminal aprobó este monto?»: la hoja propia que reemplaza al diálogo del sistema al registrar un cobro con tarjeta o mixto.
/// Cifra grande (lo que debe mostrar la terminal), «Sí, aprobó $450.00» como único botón principal y «Revisar el monto» como
/// secundario. Solo presentación: el cobro y sus avisos son los de siempre (`TaquillaCobroView.enviar`).
struct V4TaquillaConfirmaMonto: View {
    @Environment(\.piel) private var piel
    let monto: Double
    let detalle: String
    let confirmar: () -> Void
    let revisar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView {
            contenido(c)
        }
        .scrollBounceBehavior(.basedOnSize)
        .background(c.bg.ignoresSafeArea())
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taquilla.cobro.terminal")
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        // Cerrarla de un deslizamiento equivale a «Revisar el monto»: no registra nada.
    }

    private func contenido(_ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("¿La terminal aprobó este monto?")
                .font(V4Taq.texto(19, .semibold))
                .foregroundStyle(c.tx2)
                .accessibilityAddTraits(.isHeader)
            Text(Formato.moneda(monto))
                .font(V4Taq.cifra(56))
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .accessibilityLabel(TaquillaTextos.preguntaMontoTarjeta(monto: monto))
                .accessibilityIdentifier("taquilla.cobro.terminal.monto")
            Text(detalle)
                .font(V4Taq.texto(17))
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
            V4Boton(titulo: TaquillaTextos.confirmarMontoTarjeta(monto: monto), estilo: .principal, alto: 56) {
                confirmar()
            }
            .accessibilityIdentifier("taquilla.cobro.terminal.si")
            V4Boton(titulo: TaquillaTextos.revisarMonto, estilo: .secundario, alto: 56) {
                revisar()
            }
            .accessibilityIdentifier("taquilla.cobro.terminal.revisar")
        }
        .padding(.horizontal, 20)
        .padding(.top, 28)
        .padding(.bottom, 16)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
