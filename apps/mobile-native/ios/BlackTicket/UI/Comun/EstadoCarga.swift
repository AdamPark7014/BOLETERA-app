import SwiftUI

/// Estado de una pantalla que carga datos: cada pantalla tiene los cuatro (nunca solo «listo»).
enum EstadoCarga<Valor> {
    case inicial
    case cargando
    case listo(Valor)
    case fallo(mensaje: String, sinSenal: Bool)

    var valor: Valor? {
        if case .listo(let v) = self { return v }
        return nil
    }

    var estaCargando: Bool {
        switch self {
        case .inicial, .cargando: return true
        default: return false
        }
    }

    /// Convierte un error en estado, con mensaje en español. La cancelación no es un fallo.
    static func desde(_ error: Error) -> EstadoCarga<Valor> {
        .fallo(mensaje: mensajeDe(error), sinSenal: (error as? ApiError)?.esSinSenal ?? false)
    }
}

/// Mensaje para la persona. Un `ApiError` ya trae el suyo; cualquier otro error sale genérico.
func mensajeDe(_ error: Error) -> String {
    if let api = error as? ApiError { return api.mensaje }
    return "Algo salió mal. Inténtalo de nuevo."
}

/// Un error de cancelación (la vista salió de pantalla) no se enseña.
func esCancelacion(_ error: Error) -> Bool {
    if error is CancellationError { return true }
    if let u = error as? URLError, u.code == .cancelled { return true }
    return false
}

/// Pinta el estado de carga: cargando, error con «Reintentar» o el contenido.
/// El contenido se queda en pantalla mientras se refresca; solo el primer arranque muestra el girador.
struct CargaView<Valor, Contenido: View>: View {
    let estado: EstadoCarga<Valor>
    var textoCargando = "Cargando…"
    var reintentar: (() -> Void)? = nil
    @ViewBuilder var contenido: (Valor) -> Contenido

    var body: some View {
        switch estado {
        case .inicial, .cargando:
            EstadoCargandoView(texto: textoCargando)
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: reintentar)
        case .listo(let valor):
            contenido(valor)
        }
    }
}
