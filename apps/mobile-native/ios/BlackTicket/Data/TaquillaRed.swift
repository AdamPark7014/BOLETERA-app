import Foundation
import Network

/// Avisa cuando el teléfono pierde o recupera la red (T5: vender sin señal). Solo dice si HAY ruta de red; que el servidor
/// conteste lo comprueban las llamadas mismas. Propio de la taquilla: no depende de otras pantallas.
@MainActor
final class TaquillaRedMonitor {
    private var monitor: NWPathMonitor?
    private var ultimo: Bool?

    /// `alCambiar(true)` cuando hay red; `alCambiar(false)` cuando no. Solo avisa cuando CAMBIA.
    func iniciar(alCambiar: @escaping @MainActor (Bool) -> Void) {
        detener()
        let nuevo: NWPathMonitor = NWPathMonitor()
        nuevo.pathUpdateHandler = { [weak self] (ruta: NWPath) in
            let hay: Bool = ruta.status == .satisfied
            Task { @MainActor in
                guard let self else { return }
                if self.ultimo == hay { return }
                self.ultimo = hay
                alCambiar(hay)
            }
        }
        nuevo.start(queue: DispatchQueue(label: "mx.boletera.taquilla.red"))
        monitor = nuevo
    }

    func detener() {
        monitor?.cancel()
        monitor = nil
        ultimo = nil
    }
}
