import CoreImage
import CoreImage.CIFilterBuiltins
import Observation
import SwiftUI
import UIKit

/// Dibuja un texto como código QR. Port de Android: `ui/QrRenderer.kt`.
///
/// Corrección de errores nivel L (el payload es corto y así los módulos salen más grandes, que es lo que
/// ayuda al lector de la puerta), módulos de tamaño entero sin suavizado y zona blanca de 4 módulos.
enum QrRenderer {
    private static let contexto = CIContext()

    /// Imagen del QR de `texto`, de unos `lado` puntos por lado (módulos enteros: puede salir un poco menor).
    static func imagen(_ texto: String, lado: CGFloat = 600) -> UIImage? {
        let filtro = CIFilter.qrCodeGenerator()
        filtro.message = Data(texto.utf8)
        filtro.correctionLevel = "L"
        guard let salida = filtro.outputImage else { return nil }
        let modulos = salida.extent.width
        guard modulos > 0 else { return nil }
        let zona: CGFloat = 4
        let factor = max(1, floor(lado / (modulos + 2 * zona)))
        // Vecino más cercano: cada módulo (1 px) se agranda sin suavizar sus bordes.
        let escalada = salida.samplingNearest().transformed(by: CGAffineTransform(scaleX: factor, y: factor))
        guard let base = contexto.createCGImage(escalada, from: escalada.extent) else { return nil }

        let margen = zona * factor
        let medida = CGSize(width: CGFloat(base.width) + 2 * margen, height: CGFloat(base.height) + 2 * margen)
        let formato = UIGraphicsImageRendererFormat()
        formato.scale = 1
        formato.opaque = true
        let renderer = UIGraphicsImageRenderer(size: medida, format: formato)
        return renderer.image { ctx in
            UIColor.white.setFill()
            ctx.fill(CGRect(origin: .zero, size: medida))
            ctx.cgContext.interpolationQuality = .none
            UIImage(cgImage: base).draw(in: CGRect(x: margen, y: margen, width: CGFloat(base.width), height: CGFloat(base.height)))
        }
    }
}

/// Calcula el código del boleto cada ventana y lleva la cuenta atrás. Todo ocurre en el teléfono: sirve sin señal.
@MainActor
@Observable
final class CodigoRotativoModelo {
    private(set) var imagen: UIImage?
    private(set) var segundosRestantes: Int = RotatingTicketCode.rotationSeconds
    /// La clave del boleto no sirve (no es hexadecimal) o no se pudo dibujar el QR.
    private(set) var fallo = false

    @ObservationIgnored private var ventanaActual: Int64 = -1

    /// Se llama desde `.task`: se cancela sola cuando la pantalla sale.
    func correr(claveHex: String, ticketId: String, eventId: String) async {
        ventanaActual = -1
        while !Task.isCancelled {
            let ahora = RotatingTicketCode.ahoraMillis()
            let ventana = RotatingTicketCode.windowAt(ahora)
            if ventana != ventanaActual {
                do {
                    let carga = try RotatingTicketCode.payload(
                        signingKeyHex: claveHex, ticketId: ticketId, eventId: eventId, nowMillis: ahora
                    )
                    let nueva = QrRenderer.imagen(carga)
                    imagen = nueva
                    fallo = (nueva == nil)
                    ventanaActual = ventana
                } catch {
                    imagen = nil
                    fallo = true
                    ventanaActual = ventana
                }
            }
            let faltan = RotatingTicketCode.millisUntilNextWindow(ahora)
            segundosRestantes = max(1, Int((faltan + 999) / 1000))
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
    }
}

/// QR rotativo de un boleto con su cuenta atrás. Sube el brillo al máximo mientras está en pantalla.
@MainActor
struct CodigoRotativoView: View {
    @Environment(\.piel) private var piel

    let boleto: WalletTicket
    let eventId: String
    var lado: CGFloat = 280

    @State private var modelo = CodigoRotativoModelo()
    /// Esta pieza ya subió el brillo: así un `onAppear` repetido no deja el contador de `Brillo` descuadrado
    /// y el brillo siempre se devuelve al salir.
    @State private var brilloSubido = false

    var body: some View {
        VStack(spacing: 12) {
            qr
            cuentaAtras
        }
        .task(id: boleto.id) {
            await modelo.correr(claveHex: boleto.signingKey, ticketId: boleto.id, eventId: eventId)
        }
        .onAppear {
            if !brilloSubido {
                brilloSubido = true
                Brillo.maximo()
            }
        }
        .onDisappear {
            if brilloSubido {
                brilloSubido = false
                Brillo.restaurar()
            }
        }
    }

    private var qr: some View {
        Group {
            if let imagen = modelo.imagen {
                Image(uiImage: imagen)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
            } else if modelo.fallo {
                VStack(spacing: 8) {
                    IconoBT("exclamationmark.triangle.fill", tam: 35).font(.system(size: 32)).foregroundStyle(.red)
                    Text("Este boleto no se puede mostrar. Actualiza tus boletos con señal.")
                        .font(Tipografia.texto(14)).foregroundStyle(.black).multilineTextAlignment(.center)
                }
                .padding(16)
            } else {
                ProgressView().tint(.black)
            }
        }
        .frame(width: lado, height: lado)
        .background(Color.white, in: RoundedRectangle(cornerRadius: piel.v2 ? BtRadio.md : 16, style: .continuous))
        .accessibilityLabel("Código QR del boleto. Cambia cada \(RotatingTicketCode.rotationSeconds) segundos.")
    }

    private var cuentaAtras: some View {
        let total = Double(RotatingTicketCode.rotationSeconds)
        let avance = max(0, min(1, Double(modelo.segundosRestantes) / total))
        return VStack(spacing: 6) {
            ProgressView(value: avance)
                .tint(modelo.segundosRestantes <= 3 ? piel.aviso : piel.acento)
                .frame(width: lado)
            // Con letra máxima (AX5) la frase no cabe en una línea: puede ocupar dos o tres, nunca se corta con «…»
            // (COMP-R7-01). `fixedSize` vertical hace que la página mida su alto completo.
            Text("Se renueva en \(modelo.segundosRestantes) s")
                .font(Tipografia.cifra(14, .semibold))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(nil)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}
