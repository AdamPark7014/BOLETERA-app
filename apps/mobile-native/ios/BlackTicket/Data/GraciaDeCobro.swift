import Foundation

/// Cuánto ignora «Confirmar cobro» los toques al abrir Cobrar: el segundo toque de un doble toque en «Cobrar» (o en «Confirmar», con
/// la hoja del monto de la terminal) no registra la venta. La web y Android esperan lo mismo; no se confía en la animación.
enum GraciaDeCobro {
    static let segundos: TimeInterval = 0.45

    /// Con las dos horas en el mismo reloj monótono (`ProcessInfo.systemUptime`): si el toque ya cuenta.
    static func aceptaElToque(abiertoEn: TimeInterval, ahora: TimeInterval) -> Bool {
        return ahora - abiertoEn >= segundos
    }
}
