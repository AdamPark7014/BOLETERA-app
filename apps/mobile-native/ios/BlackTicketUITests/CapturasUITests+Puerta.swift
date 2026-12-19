import UIKit
import XCTest

/// RONDA 7 · Puerta y mapa: los veredictos de demostración completos y el barrido de asientos del mapa.
extension CapturasUITests {

    // MARK: - Veredictos de la puerta

    /// Cada código `demo:xxx` de `CodigoDemoPuerta` (Data/PuertaRonda8.swift) con el nombre de su captura. Un código por vez: el
    /// campo de demostración se vacía solo al pulsar «Probar» (PU6-04) y `veredictoDeDemostracion` borra lo que quede. El orden
    /// importa en `demo:sinred`: la primera vez dice «PASA SIN CONFIRMAR» y la segunda «YA ENTRÓ» (sin señal).
    /// `demo:entrada` y `demo:salida` no se repiten aquí: con el modo Entrada eligiendo `demo:pase` sale lo mismo que `demo:entrada`,
    /// y `veredicto-salida` (más abajo) ya fotografía el de Salida.
    static let veredictosDeEntrada: [(codigo: String, captura: String)] = [
        ("demo:pase", "veredicto-pase"),
        ("demo:yaentro", "veredicto-yaentro"),
        ("demo:rechazo", "veredicto-rechazo"),
        ("demo:noboleto", "veredicto-noboleto"),
        ("demo:repite", "veredicto-aviso"),
        ("demo:sinconfirmar", "veredicto-sinconfirmar"),
        ("demo:sinred", "veredicto-sinred"),
        ("demo:sinred", "veredicto-sinred-yaentro")
    ]

    /// Todos los veredictos del escáner, uno tras otro, cada uno en la pantalla que le toca (en letra grande y letra máxima también).
    func veredictosDePuerta() {
        for veredicto in Self.veredictosDeEntrada {
            veredictoDeDemostracion(veredicto.codigo, captura: veredicto.captura)
        }
    }

    /// «Sin permiso» y «Sesión vencida»: van al final de la prueba por si «Sesión vencida» saca a la persona de la app.
    func veredictosDeAviso() {
        cerrarHojasAbiertas()
        _ = irAPestana("Escanear")
        pausa(0.8)
        veredictoDeDemostracion("demo:sinpermiso", captura: "veredicto-sinpermiso")
        veredictoDeDemostracion("demo:vencida", captura: "veredicto-vencida")
        ocultarCampoDemo()
    }

    // MARK: - Mapa: asientos por barrido

    /// Número de fichas «Quitar Fila…» (uno por asiento elegido) en la ficha del evento.
    func asientosElegidosAhora() -> Int {
        return app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Quitar Fila")).count
    }

    /// Último recurso para elegir dos asientos cuando los toques fijos de `flujoDelMapa` no cayeron en ninguno (cámara acercada a la
    /// zona, pero con otra separación entre asientos por la disposición nueva del mapa). Recorre en cuadrícula una franja alrededor del
    /// centro del plano; tras cada toque cuenta las fichas «Quitar Fila…»: si bajó, el toque deseleccionó un asiento y se repite
    /// ese mismo punto; se detiene con dos asientos elegidos. Devuelve cuántos quedaron.
    func barridoDeAsientos(_ mapa: XCUIElement) -> Int {
        guard mapa.exists else { return 0 }
        var elegidos = asientosElegidosAhora()
        var puntos: [(Double, Double)] = []
        for dy in [0.0, 14.0, -14.0, 28.0, -28.0, 42.0, -42.0] {
            for dx in [-8.0, 8.0, -24.0, 24.0, -40.0, 40.0, -56.0, 56.0, -72.0, 72.0] {
                puntos.append((dx, dy))
            }
        }
        for (dx, dy) in puntos where elegidos < 2 {
            let coordenada = puntoDesdeElCentro(mapa, dx: dx, dy: dy)
            // Un punto en el pie de compra (total o «Comprar») no es un asiento.
            if coordenada.screenPoint.y > techoDelPieDeCompra() { continue }
            if coordenada.screenPoint.y < 90 { continue }
            let antes = elegidos
            coordenada.tap()
            pausa(0.8)
            if cerrarDesglose() { continue }
            elegidos = asientosElegidosAhora()
            if elegidos < antes {
                // Se quitó un asiento ya elegido: se vuelve a tocar el mismo punto.
                coordenada.tap()
                pausa(0.8)
                if cerrarDesglose() { continue }
                elegidos = asientosElegidosAhora()
            }
        }
        if elegidos == 0 {
            volcar("barrido-sin-asientos")
        }
        return elegidos
    }
}
