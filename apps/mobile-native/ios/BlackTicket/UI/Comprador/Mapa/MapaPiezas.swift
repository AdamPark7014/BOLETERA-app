import SwiftUI
import UIKit

// Piezas del mapa del recinto: botones, leyenda, avisos y esqueleto. Port de Android: `ui/mapa/MapaPiezas.kt`.
// Todas usan la piel del comprador (`\.piel`), la escala de `Escala.swift` y objetivos táctiles de 48 pt.

/// Colores de los controles del mapa: en v2 siguen el tema (superficie y letra de Noche o de Marfil); antes eran SIEMPRE un velo
/// negro con letra de la piel, y en Marfil «Ver todo» y «Escenario» quedaban en gris oscuro sobre negro (captura de CI 20-12).
private extension Piel {
    var controlMapaFondo: Color { v2 ? bt.surface2 : Color(hex: 0x0F0F0F, opacidad: 0.9) }
    var controlMapaIcono: Color { v2 ? bt.goldText : Marca.doradoSuave }
}

/// Botón redondo del mapa: 48 pt táctiles, 44 pt visibles sobre un velo oscuro (MAPA-R4-08: medía 40 y la guía pide 44).
struct BotonMapa: View {
    @Environment(\.piel) private var piel
    let icono: String
    let descripcion: String
    /// Grados que se gira el ícono (la flecha del escenario apunta hacia donde está); 0 = sin girar.
    var giro: Double = 0
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            IconoBT(icono, tam: 20)
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(piel.controlMapaIcono)
                .rotationEffect(.degrees(giro))
                .frame(width: 44, height: 44)
                .background(piel.controlMapaFondo, in: Circle())
                .overlay(Circle().stroke(piel.borde, lineWidth: 1))
                .frame(width: Alto.toque, height: Alto.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(descripcion)
        .accessibilityAddTraits(.isButton)
    }
}

/// «Ver todo»: vuelve al encuadre completo.
struct ChipVerTodo: View {
    @Environment(\.piel) private var piel
    /// Solo el ícono (el nombre sigue en la etiqueta de accesibilidad): lo elige la barra de controles cuando el texto no cabe
    /// entero. Nunca se enseña un «Ver to…» cortado (MAPA-R6-05).
    var soloIcono: Bool = false
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            HStack(spacing: Esp.mini + 2) {
                IconoBT("arrow.up.left.and.arrow.down.right", tam: 15)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(piel.controlMapaIcono)
                if !soloIcono {
                    Text("Ver todo")
                        .font(Tipo.secundarioSemi)
                        .foregroundStyle(piel.tinta)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }
            }
            .padding(.horizontal, Esp.s + Esp.mini)
            .frame(minWidth: 44, minHeight: 44)
            .background(piel.controlMapaFondo, in: RoundedRectangle(cornerRadius: Radio.chip, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radio.chip, style: .continuous).stroke(piel.borde, lineWidth: 1))
            .frame(minWidth: Alto.toque, minHeight: Alto.toque)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Ver todo el recinto")
        .accessibilityAddTraits(.isButton)
    }
}

/// «Escenario»: lleva el escenario al centro del marco. Vive en la barra de controles, FUERA del plano, para no tapar nunca los
/// asientos (antes era una píldora dentro del plano pegada al borde, MAPA-R4-05). La flecha gira hacia donde está.
struct ChipEscenario: View {
    @Environment(\.piel) private var piel
    let nombre: String
    /// Grados que se gira la flecha que apunta hacia arriba.
    let giro: Double
    /// Con letra muy grande solo el ícono (el nombre sigue en la etiqueta de accesibilidad).
    let soloIcono: Bool
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            HStack(spacing: Esp.mini + 2) {
                IconoBT("arrow.up", tam: 15)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(piel.controlMapaIcono)
                    .rotationEffect(.degrees(giro))
                if !soloIcono {
                    Text(nombre)
                        .font(Tipo.secundarioSemi)
                        .foregroundStyle(piel.tinta)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }
            }
            .padding(.horizontal, Esp.s + Esp.mini)
            .frame(minWidth: 44, minHeight: 44)
            .background(piel.controlMapaFondo, in: RoundedRectangle(cornerRadius: Radio.chip, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radio.chip, style: .continuous).stroke(piel.borde, lineWidth: 1))
            .frame(minWidth: Alto.toque, minHeight: Alto.toque)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Ir al \(nombre.lowercased())")
        .accessibilityAddTraits(.isButton)
    }
}

/// La leyenda de colores: un cuadro por tramo de precio, más la trama de «Agotada». El color nunca va solo: lleva su precio.
/// Solo explica lo que se ve (`LeyendaDelMapa`): «Ocupado» y «Apartado» con los asientos a la vista y «Tu elección» si ya hay una.
/// El aviso de qué hacer ya no vive aquí: es uno solo, debajo del mapa (`HintDelMapa`, MAPA-R6-04).
struct LeyendaMapa: View {
    @Environment(\.piel) private var piel
    let tramos: [TramoPrecio]
    let hayAgotadas: Bool
    /// Los estados de asiento que se explican (vacío: el mapa no tiene asientos a la vista).
    var estados: [EstadoVisualAsiento] = []

    var body: some View {
        CompradorFlujo {
            ForEach(tramos, id: \.indice) { t in
                HStack(spacing: 6) {
                    RoundedRectangle(cornerRadius: 3, style: .continuous)
                        .fill(Color(hex: t.color))
                        .frame(width: 12, height: 12)
                    Text(t.etiqueta)
                        .font(Tipo.etiqueta)
                        .monospacedDigit()
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Color de \(t.etiqueta)")
            }
            if hayAgotadas {
                HStack(spacing: 6) {
                    MuestraRayada().frame(width: 12, height: 12)
                    Text("Agotada")
                        .font(Tipo.etiqueta)
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Rayado: agotada")
            }
            // Cada estado del mapa acercado se explica con LA MISMA FORMA que lleva en el mapa (no solo el color):
            // ocupado = contorno con raya, apartado = contorno de rayitas con reloj, tu elección = disco con aro.
            ForEach(estados, id: \.self) { (e: EstadoVisualAsiento) in
                muestraDeLeyenda(estado: e, texto: LeyendaDelMapa.etiqueta(e))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Esp.s + Esp.mini)
        .padding(.vertical, Esp.s)
    }
}

extension LeyendaMapa {
    /// Un asiento dibujado como en el mapa, con su palabra: lo que significa cada forma de los asientos.
    fileprivate func muestraDeLeyenda(estado: EstadoVisualAsiento, texto: String) -> some View {
        HStack(spacing: 6) {
            MuestraAsiento(estado: estado)
                .frame(width: 18, height: 18)
            Text(texto)
                .font(Tipo.etiqueta)
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(1)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(texto)
    }
}

/// Un asiento de la leyenda, con la misma forma que en el mapa (`EstiloAsiento`): el estado se entiende sin mirar el color.
private struct MuestraAsiento: View {
    let estado: EstadoVisualAsiento

    var body: some View {
        Canvas { contexto, tamano in
            let lado: Double = Double(min(tamano.width, tamano.height))
            let cx: Double = Double(tamano.width) / 2
            let cy: Double = Double(tamano.height) / 2
            let grosor: Double = 1.7
            let r: Double = lado * 0.36
            let aro = Path(ellipseIn: CGRect(x: cx - r, y: cy - r, width: 2 * r, height: 2 * r))
            let forma: FormaAsiento = EstiloAsiento.forma(estado, diametro: lado)
            switch estado {
            case .libre:
                contexto.fill(aro, with: .color(Color(hex: PaletaMapa.tintaClara)))
            case .ocupado:
                let c = Color(hex: EstiloAsiento.ocupado)
                contexto.stroke(aro, with: .color(c), style: StrokeStyle(lineWidth: CGFloat(grosor), lineCap: .round))
                if forma.marca == .tacha {
                    var raya = Path()
                    let d: Double = r * 0.7
                    raya.move(to: CGPoint(x: cx - d, y: cy + d))
                    raya.addLine(to: CGPoint(x: cx + d, y: cy - d))
                    contexto.stroke(raya, with: .color(c), style: StrokeStyle(lineWidth: CGFloat(grosor), lineCap: .round))
                }
            case .apartado:
                let c = Color(hex: EstiloAsiento.apartado)
                contexto.stroke(
                    aro, with: .color(c),
                    style: StrokeStyle(lineWidth: CGFloat(grosor), lineCap: .butt, dash: [CGFloat(3), CGFloat(2.4)])
                )
                if forma.marca == .reloj {
                    var manos = Path()
                    manos.move(to: CGPoint(x: cx, y: cy - r * 0.55))
                    manos.addLine(to: CGPoint(x: cx, y: cy))
                    manos.addLine(to: CGPoint(x: cx + r * 0.42, y: cy))
                    contexto.stroke(manos, with: .color(c), style: StrokeStyle(lineWidth: CGFloat(grosor), lineCap: .round, lineJoin: .round))
                }
            case .elegido:
                let rAro: Double = r + 1.6
                contexto.stroke(
                    Path(ellipseIn: CGRect(x: cx - rAro, y: cy - rAro, width: 2 * rAro, height: 2 * rAro)),
                    with: .color(Color(hex: PaletaMapa.elegida)), lineWidth: 2.4
                )
                contexto.fill(aro, with: .color(Color(hex: PaletaMapa.tintaClara)))
            }
        }
        .accessibilityHidden(true)
    }
}

/// El cuadrito rayado de «Agotada» en la leyenda.
private struct MuestraRayada: View {
    var body: some View {
        Canvas { contexto, tamano in
            let marco = CGRect(origin: .zero, size: tamano)
            let forma = Path(roundedRect: marco, cornerRadius: 3)
            contexto.fill(forma, with: .color(Color(hex: PaletaMapa.agotada)))
            var capa = contexto
            capa.clip(to: forma)
            var rayas = Path()
            var x = -tamano.height
            while x < tamano.width {
                rayas.move(to: CGPoint(x: x, y: tamano.height))
                rayas.addLine(to: CGPoint(x: x + tamano.height, y: 0))
                x += 4
            }
            capa.stroke(rayas, with: .color(Color(hex: 0x6A6A6A)), lineWidth: 1.2)
        }
        .accessibilityHidden(true)
    }
}

/// El recinto sin mapa: se dice con claridad y la lista de zonas sigue siendo el camino.
struct SinMapaAviso: View {
    @Environment(\.piel) private var piel

    var body: some View {
        HStack(spacing: Esp.s + Esp.mini) {
            IconoBT("map", tam: 29)
                .font(.system(size: 26, weight: .regular))
                .foregroundStyle(Marca.doradoSuave)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("Este recinto no tiene mapa")
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                Text("Elige tu zona en la lista.")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
            }
            Spacer(minLength: 0)
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Este recinto no tiene mapa. Elige tu zona en la lista.")
    }
}

/// Aviso de que no se pudieron leer los asientos: el mapa de zonas sigue funcionando.
struct AvisoSinSenalAsientos: View {
    @Environment(\.piel) private var piel
    let reintentar: () -> Void

    var body: some View {
        HStack(spacing: Esp.s) {
            IconoBT("wifi.slash", tam: 18)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(piel.aviso)
                .accessibilityHidden(true)
            Text("Sin señal. No vimos los asientos.")
                .font(Tipo.secundario)
                .foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("mapa.asientos.sinSenal")
            Button(action: reintentar) {
                Text("Reintentar")
                    .font(Tipo.secundarioSemi)
                    .foregroundStyle(Marca.doradoSuave)
                    .padding(.horizontal, Esp.s)
                    .frame(minHeight: Alto.toque)
                    .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityIdentifier("mapa.asientos.reintentar")
        }
        .padding(.leading, Esp.m)
        .padding(.trailing, Esp.mini)
        .background(Color(hex: 0x141414, opacidad: 0.94), in: RoundedRectangle(cornerRadius: Radio.chip, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.chip, style: .continuous).stroke(piel.borde, lineWidth: 1))
    }
}

/// «Cargando asientos…»: lo que se ve mientras llegan los estados de los asientos al acercar el mapa.
struct AvisoCargandoAsientos: View {
    @Environment(\.piel) private var piel

    var body: some View {
        HStack(spacing: Esp.s) {
            ProgressView().tint(Marca.doradoSuave)
            Text("Cargando asientos…")
                .font(Tipo.secundario)
                .foregroundStyle(piel.tinta)
        }
        .padding(.horizontal, Esp.m)
        .frame(minHeight: 36)
        .background(Color(hex: 0x141414), in: Capsule())
        .overlay(Capsule().stroke(piel.borde, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("mapa.asientos.cargando")
    }
}

/// Esqueleto con la silueta del recinto mientras se lee el mapa: escenario arriba y tres gradas en herradura,
/// con un brillo que cruza (quieto con «Reducir movimiento»).
struct EsqueletoMapa: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento

    var body: some View {
        TimelineView(.animation(paused: sinMovimiento)) { linea in
            let vuelta = (linea.date.timeIntervalSinceReferenceDate / 1.5).truncatingRemainder(dividingBy: 1)
            let brillo: Double = sinMovimiento ? 0.35 : -0.3 + 1.6 * vuelta
            Canvas { contexto, tamano in
                dibujar(&contexto, tamano: tamano, brillo: brillo)
            }
        }
        .background(Color(hex: 0x080808), in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        // El estado de carga se dice con palabras, no solo con el brillo (MAPA-R6: estados visibles).
        .overlay(alignment: .bottom) {
            Text("Cargando el mapa del recinto…")
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
                .padding(.horizontal, Esp.m)
                .padding(.bottom, Esp.m)
                .accessibilityHidden(true)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Cargando el mapa del recinto")
    }

    private func dibujar(_ contexto: inout GraphicsContext, tamano: CGSize, brillo: Double) {
        let w = Double(tamano.width)
        let h = Double(tamano.height)
        let base = Color(hex: 0x1B1B1B)
        // Escenario.
        contexto.fill(
            Path(roundedRect: CGRect(x: w * 0.33, y: h * 0.07, width: w * 0.34, height: h * 0.09), cornerRadius: 8),
            with: .color(base)
        )
        // Tres gradas en herradura: arcos de -20 a 200 grados (por abajo, abiertos hacia el escenario).
        let cx = w / 2
        let cy = h * 0.52
        for k in 0...2 {
            let r = min(w, h) * (0.24 + Double(k) * 0.12)
            var arco = Path()
            var grados = -20.0
            while grados <= 200.0 {
                let a = grados * Double.pi / 180
                let punto = CGPoint(x: cx + r * cos(a), y: cy + r * sin(a))
                if grados == -20.0 { arco.move(to: punto) } else { arco.addLine(to: punto) }
                grados += 4
            }
            contexto.stroke(arco, with: .color(base), style: StrokeStyle(lineWidth: min(w, h) * 0.07, lineCap: .butt, lineJoin: .round))
        }
        // Brillo.
        let x = w * brillo
        contexto.fill(
            Path(CGRect(origin: .zero, size: tamano)),
            with: .linearGradient(
                Gradient(colors: [Color.white.opacity(0), Color.white.opacity(0.07), Color.white.opacity(0)]),
                startPoint: CGPoint(x: x - w * 0.25, y: 0),
                endPoint: CGPoint(x: x + w * 0.25, y: h * 0.4)
            )
        )
    }
}
