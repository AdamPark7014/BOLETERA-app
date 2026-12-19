import SwiftUI

/// El campo de búsqueda de Buscar. Es propio (no `.searchable`) para que haya UNA sola equis, la de borrar el texto, y
/// «Cancelar» sea una palabra (COMP-R3-05, COMP-R5-02). Con letra grande ocupa todo el ancho: lo escrito no se corta.
/// Se llama «Borrar texto» (como el del sistema) y «Cancelar» para que VoiceOver y las pruebas lo encuentren igual.
struct BuscarCampoView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    @Binding var texto: String
    var enfocado: FocusState<Bool>.Binding
    /// La tecla «Buscar» del teclado.
    let alEnviar: () -> Void

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    private var marcador: Color {
        Color(hex: AuthDisposicion.marcadorLegible(sobre: piel.hex.superficie))
    }

    var body: some View {
        let cancelarVisible: Bool = BuscarCampoLogica.muestraCancelar(enfocado: enfocado.wrappedValue)
        Group {
            if BuscarCampoLogica.cancelarDebajo(letraGrande: letraGrande) {
                // Letra grande: el campo a todo el ancho y «Cancelar» (texto) debajo, a la derecha.
                VStack(alignment: .trailing, spacing: 0) {
                    campo
                    if cancelarVisible { cancelar }
                }
            } else {
                HStack(spacing: Esp.s) {
                    campo
                    if cancelarVisible { cancelar }
                }
            }
        }
        .animation(.easeOut(duration: 0.15), value: enfocado.wrappedValue)
    }

    private var campo: some View {
        HStack(spacing: Esp.s) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(piel.tintaSuave)
                .accessibilityHidden(true)
            TextField(
                "",
                text: $texto,
                prompt: Text(BuscarCampoLogica.prompt(letraGrande: letraGrande)).foregroundStyle(marcador)
            )
            .focused(enfocado)
            .font(Tipo.cuerpo)
            .foregroundStyle(piel.tinta)
            .textInputAutocapitalization(.never)
            .submitLabel(.search)
            .onSubmit { alEnviar() }
            .accessibilityLabel("Buscar eventos, artistas o frases")
            .accessibilityIdentifier("buscar-campo")
            if BuscarCampoLogica.muestraBorrar(texto: texto) {
                borrar
            }
        }
        .padding(.leading, Esp.m)
        .padding(.trailing, texto.isEmpty ? Esp.m : Esp.mini)
        .frame(minHeight: Alto.campo)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Radio.campo, style: .continuous)
                .stroke(enfocado.wrappedValue ? piel.acento : piel.borde, lineWidth: enfocado.wrappedValue ? 2 : 1)
        )
        .contentShape(Rectangle())
        .onTapGesture { enfocado.wrappedValue = true }
    }

    /// La única equis: borra lo escrito y deja el teclado listo para escribir otra cosa.
    private var borrar: some View {
        Button {
            texto = ""
            enfocado.wrappedValue = true
        } label: {
            Image(systemName: "xmark.circle.fill")
                .font(.system(size: 18))
                .foregroundStyle(piel.tintaSuave)
                .frame(width: Alto.toque, height: Alto.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Borrar texto")
        .accessibilityIdentifier("buscar-borrar")
    }

    /// Palabra, no equis: vacía el campo y cierra el teclado.
    private var cancelar: some View {
        Button {
            texto = ""
            enfocado.wrappedValue = false
        } label: {
            Text("Cancelar")
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.acento)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .frame(minHeight: Alto.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityIdentifier("buscar-cancelar")
    }
}
