import SwiftUI

// Las piezas que comparten las cuatro hojas de venta (fases, tipos de comprador, canales y artistas): el pie fijo con el botón
// de guardar y lo que contestó el servidor, y el botón de flecha de 48 pt.

/// El pie fijo de una hoja de venta: si la última escritura falló, dice por qué (con las palabras del servidor) y, debajo, el
/// botón principal. Se pone con `.safeAreaInset(edge: .bottom, spacing: 0) { AdminEvVentaPie(…) { … } }` sobre el `AdminHojaMarco`.
struct AdminEvVentaPie: View {
    let textoDelBoton: String
    var problema: String? = nil
    /// Hay un guardado en curso: el botón gira y no acepta otro toque.
    var trabajando = false
    /// Solo se apaga cuando el dato no se puede guardar todavía (el reparto de canales que no suma 100).
    var habilitado = true
    var accion: () -> Void

    var body: some View {
        AdminEvPieFijo {
            if let problema, !problema.isEmpty {
                AdminV2Aviso(texto: problema, tipo: .error)
            }
            BotonBT(titulo: textoDelBoton, cargando: trabajando) {
                accion()
            }
            .disabled(!habilitado)
        }
    }
}

/// Un botón de solo ícono (subir, bajar, quitar) de 48 × 48 pt, con su descripción para VoiceOver. Apagado se ve tenue y no se toca.
struct AdminEvVentaBotonDeFlecha: View {
    @Environment(\.piel) private var piel
    let icono: String
    let descripcion: String
    var habilitado = true
    var accion: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        let tinta: Color = habilitado ? colores.text1 : colores.text3
        Button(action: accion) {
            IconoBT(icono, tam: 22)
                .foregroundStyle(tinta)
                .opacity(habilitado ? 1 : 0.4)
                .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .disabled(!habilitado)
        .accessibilityLabel(descripcion)
    }
}
