import Foundation
import Network

/// Avisa cuando el teléfono gana o pierde la red. Con red, la puerta manda lo escaneado sin señal y refresca la lista
/// de boletos; sin red, valida con la lista que ya tiene guardada.
///
/// `NWPathMonitor` avisa una vez al arrancar (con el estado de ahora) y luego en cada cambio. «Hay red» solo quiere
/// decir que el teléfono tiene un camino: el servidor puede no contestar, y por eso el escaneo con red que falla por
/// señal se vuelve a validar en el teléfono (ver `PuertaModelo.leido`).
@MainActor
final class MonitorRedPuerta {
    private var monitor: NWPathMonitor?
    private let cola = DispatchQueue(label: "mx.blackticket.puerta.red", qos: .utility)

    /// Empieza a escuchar. Si ya estaba escuchando, reinicia.
    func iniciar(alCambiar: @escaping @MainActor (Bool) -> Void) {
        detener()
        let nuevo = NWPathMonitor()
        nuevo.pathUpdateHandler = { (ruta: NWPath) in
            let hay = ruta.status == .satisfied
            Task { @MainActor in
                alCambiar(hay)
            }
        }
        nuevo.start(queue: cola)
        monitor = nuevo
    }

    func detener() {
        monitor?.cancel()
        monitor = nil
    }
}
