import SwiftUI
import UIKit
import UIKit.UIGestureRecognizerSubclass

/// Anota cada toque de la ventana sin quedarse con ninguno (botones, desplazamiento y campos siguen igual). El pago lo usa para
/// saber si la persona sigue ahí; lo que se escribe con el teclado del sistema se anota aparte, al cambiar el campo.
struct AnotaToques: UIViewRepresentable {
    let alTocar: () -> Void

    func makeUIView(context: Context) -> VistaQueAnota {
        let vista = VistaQueAnota()
        vista.isUserInteractionEnabled = false
        vista.reconocedor.noEstorbar()
        return vista
    }

    func updateUIView(_ vista: VistaQueAnota, context: Context) {
        vista.reconocedor.alTocar = alTocar
    }

    final class VistaQueAnota: UIView {
        let reconocedor = ReconocedorQueNoEstorba(target: nil, action: nil)

        override func didMoveToWindow() {
            super.didMoveToWindow()
            reconocedor.view?.removeGestureRecognizer(reconocedor)
            window?.addGestureRecognizer(reconocedor)
        }
    }

    final class ReconocedorQueNoEstorba: UIGestureRecognizer, UIGestureRecognizerDelegate {
        var alTocar: () -> Void = {}

        func noEstorbar() {
            cancelsTouchesInView = false
            delaysTouchesBegan = false
            delaysTouchesEnded = false
            delegate = self
        }

        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
            alTocar()
            state = .failed
        }

        func gestureRecognizer(
            _ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
        ) -> Bool {
            return true
        }
    }
}
