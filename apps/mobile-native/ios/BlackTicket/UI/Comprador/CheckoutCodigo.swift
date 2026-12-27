import SwiftUI

/// «¿Tienes un código de descuento?» en el pago. Cerrado es una sola línea; al tocarla se abre el campo con «Aplicar código». Con un
/// código puesto dice cuál es, que el total ya lo incluye, y deja «Quitar». Todo lo que se decide vive en `CheckoutModelo`
/// (`validarCodigo`, `aplicarCodigo`, `quitarCodigo`) y en `CuponLogica`: aquí solo se enseña. El total sigue siendo el del servidor.
@MainActor
struct CheckoutCodigo: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Bindable var modelo: CheckoutModelo
    /// El pago v4: la misma lógica dentro de una tarjeta del sistema nuevo.
    var v4 = false
    @State private var abierto = false
    @State private var texto = ""

    var body: some View {
        if v4 {
            V4Tarjeta(relleno: V4Espacio.s2) { contenido }
                .disabled(modelo.vencido)
        } else {
            contenido
        }
    }

    private var contenido: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            if let codigo = modelo.codigoPromo {
                aplicado(codigo)
            } else if abierto {
                campo
            } else {
                invitacion
            }
            if modelo.codigoPromo == nil, let aviso = modelo.avisoCodigo {
                if v4 {
                    V4PagoAviso(texto: aviso, tono: .aviso)
                        .accessibilityIdentifier("checkout.codigo-aviso")
                } else {
                    BannerAviso(texto: aviso, tipo: .aviso)
                        .accessibilityIdentifier("checkout.codigo-aviso")
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .disabled(v4 ? false : modelo.vencido)
    }

    // MARK: Piezas

    @ViewBuilder
    private var invitacion: some View {
        if v4 {
            let c: V4Colores = piel.v4
            Button {
                abierto = true
            } label: {
                HStack(spacing: V4Espacio.s3) {
                    V4Glifo("tag", .regular, tam: 22).foregroundStyle(c.tx2)
                    Text("¿Tienes un código de descuento?")
                        .multilineTextAlignment(.leading)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    V4Glifo("caret-right", .regular, tam: 18).foregroundStyle(c.tx3)
                }
                .padding(.horizontal, V4Espacio.s2)
                .frame(minHeight: V4Espacio.toque)
                .contentShape(Rectangle())
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
            .accessibilityIdentifier("checkout.codigo-abrir")
        } else {
            Button {
                abierto = true
            } label: {
                Text("¿Tienes un código de descuento?")
                    .font(Tipografia.texto(15, .semibold))
                    .foregroundStyle(piel.acento)
                    .frame(minHeight: Alto.toque, alignment: .leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityIdentifier("checkout.codigo-abrir")
        }
    }

    private var campo: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            CampoBT(
                titulo: "Código de descuento (opcional)",
                texto: $texto,
                marcador: "CÓDIGO",
                mayusculas: .characters,
                corregir: false,
                error: modelo.motivoCodigo,
                formato: { (escrito: String) -> String in escrito.uppercased() },
                alAceptar: { aplicar() }
            )
            .onChange(of: texto) { _, _ in modelo.editoElCodigo() }
            BotonBT(
                titulo: modelo.validandoCodigo ? "Validando…" : "Aplicar código",
                estilo: .secundario,
                cargando: modelo.validandoCodigo
            ) {
                aplicar()
            }
            .disabled(modelo.validandoCodigo || CuponPagoLogica.paraValidar(texto) == nil)
            .accessibilityIdentifier("checkout.codigo-aplicar")
        }
    }

    private func aplicado(_ codigo: String) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Esp.s) {
                mensaje(codigo)
                quitar
            }
            VStack(alignment: .leading, spacing: Esp.mini) {
                mensaje(codigo)
                quitar
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func mensaje(_ codigo: String) -> some View {
        Text(CuponPagoLogica.textoAplicado(codigo))
            .font(v4 ? V4Rol.fuerte.font : Tipografia.texto(15, .semibold))
            .foregroundStyle(v4 ? piel.v4.ok : piel.acento)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("checkout.codigo-aplicado")
    }

    private var quitar: some View {
        Button {
            texto = ""
            modelo.quitarCodigo()
        } label: {
            Text("Quitar")
                .font(v4 ? V4Rol.fuerte.font : Tipografia.texto(15, .semibold))
                .foregroundStyle(v4 ? piel.v4.tx2 : piel.tintaSuave)
                .frame(minWidth: Alto.toque, minHeight: Alto.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Quitar el código de descuento")
        .accessibilityIdentifier("checkout.codigo-quitar")
    }

    private func aplicar() {
        guard !modelo.validandoCodigo else { return }
        let escrito: String = texto
        Task { await modelo.validarCodigo(escrito, api: sesion.comprador) }
    }
}
