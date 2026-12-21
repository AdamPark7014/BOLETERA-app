import SwiftUI

/// La silueta de un recinto: escenario arriba, pista y tres gradas en herradura. Es el marcador de lo que se está armando (el plano o
/// el 3D de la ficha): nunca un rectángulo negro. Se dibuja con los tonos de «Noche» (la escena es nocturna en los dos temas) y con el
/// contraste suficiente para leerse sobre el fondo: antes estaba en #1B1B1B sobre #080808 y a ojo no se veía.
struct SiluetaDelRecinto: View {
    /// 0…1: qué tan encendida está la silueta (el pulso de «cargando»).
    var encendido: Double = 0.6

    var body: some View {
        Canvas { contexto, tamano in
            Self.dibujar(&contexto, tamano: tamano, encendido: encendido)
        }
        .accessibilityHidden(true)
    }

    /// Opacidad de las gradas de adentro hacia afuera, y la de la pista y el escenario. Sin el pulso: lo mínimo que siempre se ve.
    static func opacidadMinima(grada: Int) -> Double { 0.16 + 0.04 * Double(grada) }

    private static func dibujar(_ contexto: inout GraphicsContext, tamano: CGSize, encendido: Double) {
        let noche = BtTemas.noche
        let w: CGFloat = tamano.width
        let h: CGFloat = tamano.height
        guard w > 0, h > 0 else { return }
        let pulso: Double = max(0, min(1, encendido))
        let lado: CGFloat = min(w, h)

        // Escenario.
        let escenario = Path(roundedRect: CGRect(x: w * 0.30, y: h * 0.06, width: w * 0.40, height: h * 0.10), cornerRadius: 8)
        contexto.fill(escenario, with: .color(noche.gold.opacity(0.20 + 0.14 * pulso)))
        contexto.stroke(escenario, with: .color(noche.gold.opacity(0.55)), lineWidth: 1.5)

        // Pista frente al escenario.
        let pista = Path(roundedRect: CGRect(x: w * 0.34, y: h * 0.20, width: w * 0.32, height: h * 0.13), cornerRadius: 6)
        contexto.fill(pista, with: .color(noche.text3.opacity(0.14 + 0.08 * pulso)))
        contexto.stroke(pista, with: .color(noche.text3.opacity(0.40)), lineWidth: 1)

        // Tres gradas en herradura: arcos de -20 a 200 grados (por abajo, abiertos hacia el escenario).
        let cx: CGFloat = w / 2
        let cy: CGFloat = h * 0.40
        for grada in 0...2 {
            let radio: CGFloat = lado * (0.22 + CGFloat(grada) * 0.12)
            var arco = Path()
            var grados: Double = -20
            while grados <= 200 {
                let a: Double = grados * Double.pi / 180
                let punto = CGPoint(x: cx + radio * CGFloat(cos(a)), y: cy + radio * CGFloat(sin(a)))
                if grados == -20 { arco.move(to: punto) } else { arco.addLine(to: punto) }
                grados += 4
            }
            let tono: Double = opacidadMinima(grada: grada) + 0.10 * pulso
            contexto.stroke(
                arco,
                with: .color(noche.text3.opacity(tono)),
                style: StrokeStyle(lineWidth: lado * 0.06, lineCap: .butt, lineJoin: .round)
            )
        }
    }
}
