import Foundation
import SwiftUI
import UIKit
import os

// Diagnóstico del visor 3D: qué pasó de verdad con el lienzo, dicho como texto.
//
// Contexto (21-12-2026): en el simulador de iPhone el visor avisaba «listo» y la persona veía un rectángulo NEGRO. «Listo» solo dice que el
// lienzo existe. La página (`visor3d/src/diagnostico.ts`) ahora manda renglones de lo que midió (contexto WebGL creado, perdido, tamaño del
// lienzo, llamadas de dibujo, píxeles con luz, archivos que no cargaron, errores de JS) y la app suma los suyos (la página cargó, el
// proceso de WebKit terminó, una captura de la vista). Todo queda aquí, en la bitácora del sistema (`os.Logger`, categoría «visor3d»)
// y, en compilaciones DEBUG (las de las capturas), en un elemento de accesibilidad `visor3d.diagnostico` que la prueba de capturas
// puede leer y adjuntar como texto.

/// Los últimos renglones del diagnóstico del visor, de la apertura más reciente. Se usa solo desde el hilo principal.
final class DiagnosticoVisor3D: ObservableObject {
    static let compartido = DiagnosticoVisor3D()
    static let maximoDeRenglones = 120

    @Published private(set) var texto = ""
    private(set) var renglones: [String] = []
    private let bitacora = Logger(subsystem: Bundle.main.bundleIdentifier ?? "BlackTicket", category: "visor3d")

    /// Una apertura nueva del visor: lo de la anterior ya no sirve.
    func reiniciar() {
        renglones.removeAll()
        texto = ""
    }

    func anotar(_ renglon: String) {
        let limpio = renglon.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !limpio.isEmpty else { return }
        bitacora.info("\(limpio, privacy: .public)")
        guard renglones.count < Self.maximoDeRenglones else { return }
        renglones.append(limpio)
        texto = renglones.joined(separator: "\n")
    }
}

/// Qué tan «apagada» está una imagen: sirve para saber si lo que la app enseña es un rectángulo negro o liso.
struct MedidaDeImagen: Equatable {
    /// Brillo medio de 0 a 1.
    var brillo: Double
    /// Desviación del brillo (0 = todo igual).
    var variacion: Double
    /// Píxeles opacos con algún canal de al menos 24/255.
    var conLuz: Int
    var total: Int

    /// Negro o liso: casi sin variación y sin píxeles con luz.
    var esNegroOLiso: Bool { variacion < 0.01 && conLuz < 3 }

    /// Hay una escena de verdad: formas con contraste y luz, no un fondo liso (ni oscuro ni claro). Es la prueba de lo que la
    /// persona ve en la vista web; si pasa, no se tira el 3D aunque la medición de la página diga lo contrario.
    var tieneEscena: Bool { variacion >= 0.03 && conLuz >= 12 }

    var texto: String {
        String(format: "brillo %.3f, variación %.3f, %ld/%ld px con luz", brillo, variacion, conLuz, total)
    }

    /// De bytes RGBA (4 por píxel).
    static func de(rgba: [UInt8]) -> MedidaDeImagen {
        let total = rgba.count / 4
        guard total > 0 else { return MedidaDeImagen(brillo: 0, variacion: 0, conLuz: 0, total: 0) }
        var suma = 0.0
        var sumaCuadrados = 0.0
        var conLuz = 0
        for i in 0..<total {
            let r = Double(rgba[i * 4]), g = Double(rgba[i * 4 + 1]), b = Double(rgba[i * 4 + 2])
            let alfa = rgba[i * 4 + 3]
            let l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
            suma += l
            sumaCuadrados += l * l
            if alfa >= 128, max(r, max(g, b)) >= 24 { conLuz += 1 }
        }
        let media = suma / Double(total)
        let varianza = max(0, sumaCuadrados / Double(total) - media * media)
        return MedidaDeImagen(brillo: media, variacion: varianza.squareRoot(), conLuz: conLuz, total: total)
    }

    /// De una imagen cualquiera, achicada a `lado`×`lado`. `nil` si no se pudo leer.
    static func de(imagen: UIImage, lado: Int = 24) -> MedidaDeImagen? {
        guard let cg = imagen.cgImage, lado > 0 else { return nil }
        var bytes = [UInt8](repeating: 0, count: lado * lado * 4)
        let dibujado: Bool = bytes.withUnsafeMutableBytes { (buffer: UnsafeMutableRawBufferPointer) -> Bool in
            guard let contexto = CGContext(
                data: buffer.baseAddress, width: lado, height: lado, bitsPerComponent: 8, bytesPerRow: lado * 4,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return false }
            contexto.interpolationQuality = .low
            contexto.draw(cg, in: CGRect(x: 0, y: 0, width: lado, height: lado))
            return true
        }
        return dibujado ? de(rgba: bytes) : nil
    }
}

/// Un elemento de accesibilidad que no se ve ni se toca y lleva el diagnóstico como valor. Solo en DEBUG (las capturas de CI); en lo que
/// se publica no existe, y VoiceOver nunca lee JSON de depuración.
struct DiagnosticoVisor3DOculto: View {
    #if DEBUG
    @ObservedObject private var diagnostico = DiagnosticoVisor3D.compartido

    var body: some View {
        Color.clear
            .frame(width: 2, height: 2)
            .allowsHitTesting(false)
            .accessibilityElement(children: .ignore)
            .accessibilityIdentifier("visor3d.diagnostico")
            .accessibilityLabel("Diagnóstico del visor 3D")
            .accessibilityValue(diagnostico.texto)
    }
    #else
    var body: some View { EmptyView() }
    #endif
}
