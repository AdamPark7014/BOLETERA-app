import SwiftUI
import UIKit

// Los gestos del mapa. Port de Android: `gestosDelMapa` en `ui/mapa/MapaRecintoView.kt`.
//
// Un dedo arrastra, dos pellizcan (y se mueven a la vez), un toque elige y dos toques acercan. Con el mapa en
// «Ver todo» el arrastre de un dedo NO empieza: pasa a la página y esta se desplaza (el mapa no atrapa el dedo mientras
// no hay nada que mover). Con zoom, el mapa se queda el arrastre. Al soltar, el mapa sigue con inercia.
//
// SwiftUI no da el centro del pellizco ni deja decidir si un arrastre empieza, así que los gestos viven en una vista
// transparente de UIKit encima del lienzo. El dibujo sigue siendo `Canvas`.

struct GestosMapa: UIViewRepresentable {
    let control: ControlMapa
    let alTocar: (CGPoint) -> Void

    func makeCoordinator() -> Coordinador {
        Coordinador(control: control, alTocar: alTocar)
    }

    func makeUIView(context: Context) -> UIView {
        let vista = UIView()
        vista.backgroundColor = .clear
        vista.isMultipleTouchEnabled = true
        // Los nodos de VoiceOver por zona los pone SwiftUI; esta capa solo recibe gestos.
        vista.isAccessibilityElement = false

        let c = context.coordinator
        let pellizco = UIPinchGestureRecognizer(target: c, action: #selector(Coordinador.pellizco(_:)))
        let arrastre = UIPanGestureRecognizer(target: c, action: #selector(Coordinador.arrastre(_:)))
        arrastre.minimumNumberOfTouches = 1
        arrastre.maximumNumberOfTouches = 2
        arrastre.delaysTouchesBegan = false
        let toque = UITapGestureRecognizer(target: c, action: #selector(Coordinador.toque(_:)))
        for g in [pellizco, arrastre, toque] as [UIGestureRecognizer] {
            g.delegate = c
            g.cancelsTouchesInView = false
            vista.addGestureRecognizer(g)
        }
        return vista
    }

    func updateUIView(_ vista: UIView, context: Context) {
        context.coordinator.control = control
        context.coordinator.alTocar = alTocar
    }

    @MainActor
    final class Coordinador: NSObject, UIGestureRecognizerDelegate {
        var control: ControlMapa
        var alTocar: (CGPoint) -> Void
        private var ultimoToque: (momento: TimeInterval, punto: CGPoint)?

        init(control: ControlMapa, alTocar: @escaping (CGPoint) -> Void) {
            self.control = control
            self.alTocar = alTocar
        }

        @objc func pellizco(_ g: UIPinchGestureRecognizer) {
            switch g.state {
            case .began:
                control.detener()
            case .changed:
                let centro = g.location(in: g.view)
                let factor = Double(g.scale)
                g.scale = 1
                if factor.isFinite, factor > 0, factor != 1 {
                    control.transformar(centro: centro, pan: .zero, zoom: factor)
                }
            default:
                break
            }
        }

        @objc func arrastre(_ g: UIPanGestureRecognizer) {
            switch g.state {
            case .began:
                control.detener()
                g.setTranslation(.zero, in: g.view)
            case .changed:
                let paso = g.translation(in: g.view)
                g.setTranslation(.zero, in: g.view)
                if paso != .zero {
                    control.transformar(centro: g.location(in: g.view), pan: paso, zoom: 1)
                }
            case .ended:
                // Con un dedo, el mapa sigue un poco más; con dos (pellizco) no.
                if g.numberOfTouches <= 1 {
                    control.inercia(velocidad: g.velocity(in: g.view))
                }
            default:
                break
            }
        }

        @objc func toque(_ g: UITapGestureRecognizer) {
            guard g.state == .ended else { return }
            let p = g.location(in: g.view)
            let ahora = ProcessInfo.processInfo.systemUptime
            if let previo = ultimoToque, ahora - previo.momento <= 0.3,
               hypot(p.x - previo.punto.x, p.y - previo.punto.y) < 48 {
                ultimoToque = nil
                control.dobleToque(p)
            } else {
                ultimoToque = (ahora, p)
                alTocar(p)
            }
        }

        // MARK: Delegado

        /// Con un dedo y el recinto completo en pantalla, el arrastre es de la página.
        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            guard let pan = g as? UIPanGestureRecognizer else { return true }
            if pan.numberOfTouches >= 2 { return true }
            return !control.enEncuadre
        }

        /// Pellizco y arrastre de dos dedos van juntos; con cualquier otro (el desplazamiento de la página) no.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith otra: UIGestureRecognizer) -> Bool {
            g.view === otra.view && (g is UIPinchGestureRecognizer || otra is UIPinchGestureRecognizer)
        }

        /// El desplazamiento de la página espera a ver si el arrastre del mapa empieza: así con zoom gana el mapa y,
        /// con el recinto completo (el mapa no empieza), la página se mueve sin pelear.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy otra: UIGestureRecognizer) -> Bool {
            g is UIPanGestureRecognizer && otra is UIPanGestureRecognizer && otra.view is UIScrollView
        }

        /// Un toque sobre el mapa corta el vuelo o la inercia que siga en marcha.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            control.detener()
            return true
        }
    }
}
