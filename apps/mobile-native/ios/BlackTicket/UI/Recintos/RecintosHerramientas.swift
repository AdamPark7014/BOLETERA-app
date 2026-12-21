import AVFoundation
import Observation
import Speech
import SwiftUI
import UIKit
import VisionKit

// Herramientas del teléfono para los mapas: color de una zona, dictado por voz, cámara para escanear un plano y la miniatura de
// cada recinto en la lista.

// MARK: Color de una zona

/// Los colores de las zonas vienen del mapa («#d4af37»), no de los tokens: son datos de la persona. Por eso se arman desde
/// `CGColor` y no con `Color(hex:)` (el candado de colores sueltos cuenta ese).
enum ColorZona {
    static func componentes(_ hex: String) -> (r: Double, g: Double, b: Double)? {
        var t = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.hasPrefix("#") { t.removeFirst() }
        if t.count == 3 { t = t.map { (c: Character) -> String in "\(c)\(c)" }.joined() }
        guard t.count == 6, let n = UInt32(t, radix: 16) else { return nil }
        return (Double((n >> 16) & 255) / 255, Double((n >> 8) & 255) / 255, Double(n & 255) / 255)
    }

    static func cg(_ hex: String, opacidad: Double = 1) -> CGColor {
        let c = componentes(hex) ?? (r: 0.56, g: 0.64, b: 0.72)
        return CGColor(srgbRed: CGFloat(c.r), green: CGFloat(c.g), blue: CGFloat(c.b), alpha: CGFloat(opacidad))
    }

    static func de(_ hex: String, opacidad: Double = 1) -> Color {
        Color(cg(hex, opacidad: opacidad))
    }

    /// ¿El color es claro? Decide si el texto que va encima es negro o blanco.
    static func esClaro(_ hex: String) -> Bool {
        guard let c = componentes(hex) else { return false }
        return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.6
    }

    /// Los colores que se ofrecen para una zona (los del motor y algunos más). El primero es el dorado de la marca.
    static let paleta: [String] = [
        "#d4af37", "#5b8def", "#e0627a", "#3fb58f", "#a678f0", "#f08c3c",
        "#8fa3b8", "#4fb7d6", "#c0c24f", "#d96ba3", "#7a6ff0", "#9aa0a6",
    ]
}

// MARK: Dictado por voz

/// Dictado con el reconocimiento de voz del teléfono (español de México; en el aparato si puede). La persona toca el micrófono,
/// habla y el texto aparece en el campo; vuelve a tocar para parar. Pide permiso de micrófono y de voz la primera vez.
@MainActor
@Observable
final class DictadoVoz {
    enum Estado: Equatable {
        case inactivo
        case escuchando
        case sinPermiso(String)
        case noDisponible(String)
    }

    private(set) var estado: Estado = .inactivo
    var escuchando: Bool { estado == .escuchando }

    @ObservationIgnored private var reconocedor: SFSpeechRecognizer?
    @ObservationIgnored private let motor = AVAudioEngine()
    @ObservationIgnored private var peticion: SFSpeechAudioBufferRecognitionRequest?
    @ObservationIgnored private var tarea: SFSpeechRecognitionTask?
    @ObservationIgnored private var alTexto: ((String) -> Void)?

    /// Empieza a escuchar; `alTexto` recibe la transcripción de ESTA toma (completa, no por pedazos) cada vez que cambia.
    func empezar(alTexto: @escaping (String) -> Void) async {
        if escuchando { return }
        self.alTexto = alTexto
        let permisoVoz = await Self.pedirPermisoDeVoz()
        guard permisoVoz else {
            estado = .sinPermiso("Para dictar, activa «Reconocimiento de voz» para Black Ticket en Ajustes del teléfono.")
            return
        }
        let permisoMicro = await AVAudioApplication.requestRecordPermission()
        guard permisoMicro else {
            estado = .sinPermiso("Para dictar, activa el micrófono para Black Ticket en Ajustes del teléfono.")
            return
        }
        let r = SFSpeechRecognizer(locale: Locale(identifier: "es-MX")) ?? SFSpeechRecognizer()
        guard let r, r.isAvailable else {
            estado = .noDisponible("El dictado no está disponible ahora. Escribe el texto o usa el micrófono del teclado.")
            return
        }
        reconocedor = r
        do {
            let sesionAudio = AVAudioSession.sharedInstance()
            try sesionAudio.setCategory(.record, mode: .measurement, options: .duckOthers)
            try sesionAudio.setActive(true, options: .notifyOthersOnDeactivation)
            let nueva = SFSpeechAudioBufferRecognitionRequest()
            nueva.shouldReportPartialResults = true
            if r.supportsOnDeviceRecognition { nueva.requiresOnDeviceRecognition = true }
            peticion = nueva
            let entrada = motor.inputNode
            let formato = entrada.outputFormat(forBus: 0)
            entrada.removeTap(onBus: 0)
            Self.instalarTap(entrada, formato: formato, peticion: nueva)
            motor.prepare()
            try motor.start()
            tarea = Self.iniciarTarea(r, nueva) { [weak self] (texto: String?, termino: Bool) in
                Task { @MainActor in
                    guard let self else { return }
                    if let texto { self.alTexto?(texto) }
                    if termino { self.parar() }
                }
            }
            estado = .escuchando
        } catch {
            parar()
            estado = .noDisponible("No se pudo abrir el micrófono. Cierra lo que lo esté usando e inténtalo otra vez.")
        }
    }

    func parar() {
        if motor.isRunning {
            motor.stop()
            motor.inputNode.removeTap(onBus: 0)
        }
        peticion?.endAudio()
        tarea?.cancel()
        peticion = nil
        tarea = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        if estado == .escuchando { estado = .inactivo }
    }

    func olvidarAviso() {
        if estado != .escuchando { estado = .inactivo }
    }

    /// El micrófono entrega los trozos de audio en su propio hilo: el cierre se arma fuera del actor principal.
    private nonisolated static func instalarTap(
        _ entrada: AVAudioInputNode, formato: AVAudioFormat, peticion: SFSpeechAudioBufferRecognitionRequest
    ) {
        entrada.installTap(onBus: 0, bufferSize: 1024, format: formato) { (buffer: AVAudioPCMBuffer, _: AVAudioTime) in
            peticion.append(buffer)
        }
    }

    private nonisolated static func iniciarTarea(
        _ r: SFSpeechRecognizer, _ peticion: SFSpeechAudioBufferRecognitionRequest,
        alResultado: @escaping @Sendable (String?, Bool) -> Void
    ) -> SFSpeechRecognitionTask {
        r.recognitionTask(with: peticion) { (resultado: SFSpeechRecognitionResult?, error: Error?) in
            alResultado(resultado?.bestTranscription.formattedString, (resultado?.isFinal ?? false) || error != nil)
        }
    }

    private static func pedirPermisoDeVoz() async -> Bool {
        let actual = SFSpeechRecognizer.authorizationStatus()
        if actual == .authorized { return true }
        if actual != .notDetermined { return false }
        return await withCheckedContinuation { (continuacion: CheckedContinuation<Bool, Never>) in
            SFSpeechRecognizer.requestAuthorization { (estado: SFSpeechRecognizerAuthorizationStatus) in
                continuacion.resume(returning: estado == .authorized)
            }
        }
    }
}

// MARK: Cámara de documentos

/// La cámara que encuadra y endereza una hoja (la de «Notas»). No existe en el simulador: `disponible` lo dice.
struct EscanerPlanoView: UIViewControllerRepresentable {
    let alTerminar: (UIImage?) -> Void
    let alCancelar: () -> Void

    static var disponible: Bool { VNDocumentCameraViewController.isSupported }

    func makeUIViewController(context: Context) -> VNDocumentCameraViewController {
        let v = VNDocumentCameraViewController()
        v.delegate = context.coordinator
        return v
    }

    func updateUIViewController(_ uiViewController: VNDocumentCameraViewController, context: Context) {}

    func makeCoordinator() -> Coordinador {
        Coordinador(alTerminar: alTerminar, alCancelar: alCancelar)
    }

    final class Coordinador: NSObject, VNDocumentCameraViewControllerDelegate {
        let alTerminar: (UIImage?) -> Void
        let alCancelar: () -> Void

        init(alTerminar: @escaping (UIImage?) -> Void, alCancelar: @escaping () -> Void) {
            self.alTerminar = alTerminar
            self.alCancelar = alCancelar
        }

        func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
            // Un plano es una sola hoja: si escanearon varias, se usa la primera.
            let imagen: UIImage? = scan.pageCount > 0 ? scan.imageOfPage(at: 0) : nil
            alTerminar(imagen)
        }

        func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
            alCancelar()
        }

        func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
            alTerminar(nil)
        }
    }
}

// MARK: Miniaturas de la lista

/// La silueta de cada mapa para la lista de recintos. Sale de `venues/:id/layout?view=summary` (zonas con contorno y color, sin
/// butacas, unos pocos KB). Un servidor viejo no sabe armarla: entonces se baja el mapa completo (unos 7 MB). Se hace UNA a la vez,
/// solo de las filas que se ven, y se guarda en el disco con la versión del mapa como llave: la siguiente vez no se descarga nada.
actor MiniaturasMapa {
    static let compartida = MiniaturasMapa()

    private var cola: Task<Void, Never>?
    private var enMemoria: [String: UIImage] = [:]

    private static var carpeta: URL {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        return base.appendingPathComponent("recintos-miniaturas", isDirectory: true)
    }

    static func clave(_ r: RecintoResumen) -> String? {
        guard let layout = r.layoutId, r.tieneMapa else { return nil }
        let version = r.actualizado.unicodeScalars.map { (c: Unicode.Scalar) -> String in
            CharacterSet.alphanumerics.contains(c) ? String(c) : "_"
        }.joined()
        return "\(layout)-\(version)"
    }

    /// `estiloV4`: la silueta del diseño v4 (sin fondo, zonas con su forma y filo, escenario gris); se guarda aparte de la de siempre.
    func imagen(para recinto: RecintoResumen, servicio: RecintosServicio, estiloV4: Bool = false) async -> UIImage? {
        guard let base = Self.clave(recinto) else { return nil }
        let clave: String = estiloV4 ? base + "-v4" : base
        if let m = enMemoria[clave] { return m }
        if let d = Self.leerDisco(clave) {
            enMemoria[clave] = d
            return d
        }
        let anterior = cola
        let tarea = Task { () -> UIImage? in
            _ = await anterior?.value
            if Task.isCancelled { return nil }
            if let d = Self.leerDisco(clave) { return d }
            let resumen: ResumenMapa? = try? await servicio.cargarResumen(recinto.id)
            if Task.isCancelled { return nil }
            let imagen: UIImage
            if let resumen {
                imagen = await Task.detached(priority: .utility) { () -> UIImage in
                    estiloV4 ? MiniaturasMapa.dibujarV4(resumen) : MiniaturasMapa.dibujar(resumen)
                }.value
            } else {
                guard let capa = try? await servicio.cargarCapa(recinto.id), let doc = capa.doc, !Task.isCancelled else { return nil }
                imagen = await Task.detached(priority: .utility) { () -> UIImage in
                    estiloV4 ? MiniaturasMapa.dibujarV4(doc) : MiniaturasMapa.dibujar(doc)
                }.value
            }
            Self.guardarDisco(imagen, clave)
            return imagen
        }
        cola = Task { _ = await tarea.value }
        let resultado: UIImage? = await withTaskCancellationHandler {
            await tarea.value
        } onCancel: {
            tarea.cancel()
        }
        if let resultado { enMemoria[clave] = resultado }
        return resultado
    }

    private static func leerDisco(_ clave: String) -> UIImage? {
        let url = carpeta.appendingPathComponent(clave + ".png")
        guard let datos = try? Data(contentsOf: url) else { return nil }
        return UIImage(data: datos)
    }

    private static func guardarDisco(_ imagen: UIImage, _ clave: String) {
        guard let datos = imagen.pngData() else { return }
        try? FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        try? datos.write(to: carpeta.appendingPathComponent(clave + ".png"), options: .atomic)
    }

    /// Diseño v4, desde el resumen del servidor: sin fondo (lo pone la tarjeta), cada zona con su misma forma del plano, relleno suave y
    /// filo de su color, y el escenario en gris.
    static func dibujarV4(_ resumen: ResumenMapa, tam: CGSize = CGSize(width: 240, height: 160)) -> UIImage {
        var minX = Double.greatestFiniteMagnitude
        var minY = Double.greatestFiniteMagnitude
        var maxX = -Double.greatestFiniteMagnitude
        var maxY = -Double.greatestFiniteMagnitude
        func incluir(_ x: Double, _ y: Double) {
            minX = min(minX, x)
            minY = min(minY, y)
            maxX = max(maxX, x)
            maxY = max(maxY, y)
        }
        for z in resumen.zonas { for p in z.contorno where p.count >= 2 { incluir(p[0], p[1]) } }
        if let e = resumen.escenario {
            incluir(e.x, e.y)
            incluir(e.x + e.ancho, e.y + (e.fondo ?? 20))
        }
        let ancho = max(maxX - minX, 1)
        let alto = max(maxY - minY, 1)
        let margen: CGFloat = 10
        let escala = min((tam.width - margen * 2) / CGFloat(ancho), (tam.height - margen * 2) / CGFloat(alto))
        let origenX = (tam.width - CGFloat(ancho) * escala) / 2 - CGFloat(minX) * escala
        let origenY = (tam.height - CGFloat(alto) * escala) / 2 - CGFloat(minY) * escala
        func px(_ x: Double) -> CGFloat { origenX + CGFloat(x) * escala }
        func py(_ y: Double) -> CGFloat { origenY + CGFloat(y) * escala }
        let formato = UIGraphicsImageRendererFormat.default()
        formato.scale = 2
        formato.opaque = false
        return UIGraphicsImageRenderer(size: tam, format: formato).image { (contexto: UIGraphicsImageRendererContext) in
            let c = contexto.cgContext
            if let e = resumen.escenario {
                let r = CGRect(x: px(e.x), y: py(e.y), width: CGFloat(e.ancho) * escala, height: CGFloat(e.fondo ?? 20) * escala)
                let ruta = UIBezierPath(roundedRect: r, cornerRadius: min(r.height, r.width) * 0.2)
                UIColor.systemGray.withAlphaComponent(0.22).setFill()
                ruta.fill()
                UIColor.systemGray.withAlphaComponent(0.55).setStroke()
                ruta.lineWidth = 1
                ruta.stroke()
            }
            c.setLineJoin(.round)
            c.setLineWidth(1.2)
            for z in resumen.zonas {
                c.setFillColor(ColorZona.cg(z.color, opacidad: 0.42))
                c.setStrokeColor(ColorZona.cg(z.color, opacidad: 0.95))
                c.beginPath()
                for (i, p) in z.contorno.enumerated() where p.count >= 2 {
                    let q = CGPoint(x: px(p[0]), y: py(p[1]))
                    if i == 0 { c.move(to: q) } else { c.addLine(to: q) }
                }
                c.closePath()
                c.drawPath(using: .fillStroke)
            }
        }
    }

    /// Diseño v4, desde el mapa completo (servidor viejo): igual que arriba, con las butacas como puntos y las zonas de pie con su forma.
    static func dibujarV4(_ doc: MapaDoc, tam: CGSize = CGSize(width: 240, height: 160)) -> UIImage {
        let l = MotorMapa.limites(doc, relleno: 20)
        let margen: CGFloat = 10
        let ancho = CGFloat(l.ancho)
        let alto = CGFloat(l.alto)
        let escala = min((tam.width - margen * 2) / ancho, (tam.height - margen * 2) / alto)
        let origenX = (tam.width - ancho * escala) / 2 - CGFloat(l.minX) * escala
        let origenY = (tam.height - alto * escala) / 2 - CGFloat(l.minY) * escala
        func px(_ x: Double) -> CGFloat { origenX + CGFloat(x) * escala }
        func py(_ y: Double) -> CGFloat { origenY + CGFloat(y) * escala }
        let formato = UIGraphicsImageRendererFormat.default()
        formato.scale = 2
        formato.opaque = false
        return UIGraphicsImageRenderer(size: tam, format: formato).image { (contexto: UIGraphicsImageRendererContext) in
            let c = contexto.cgContext
            if let e = doc.escenario {
                let r = CGRect(x: px(e.x), y: py(e.y), width: CGFloat(e.ancho) * escala, height: CGFloat(e.fondo ?? 20) * escala)
                let ruta = UIBezierPath(roundedRect: r, cornerRadius: min(r.height, r.width) * 0.2)
                UIColor.systemGray.withAlphaComponent(0.22).setFill()
                ruta.fill()
                UIColor.systemGray.withAlphaComponent(0.55).setStroke()
                ruta.lineWidth = 1
                ruta.stroke()
            }
            c.setLineJoin(.round)
            c.setLineWidth(1.2)
            let punto: CGFloat = max(1.1, CGFloat(doc.escala * MotorMapa.pasoButacaM) * escala * 0.7)
            for z in doc.secciones {
                if z.asientos.isEmpty, let forma = z.forma, forma.count >= 3 {
                    c.setFillColor(ColorZona.cg(z.color, opacidad: 0.42))
                    c.setStrokeColor(ColorZona.cg(z.color, opacidad: 0.95))
                    c.beginPath()
                    for (i, p) in forma.enumerated() where p.count >= 2 {
                        let q = CGPoint(x: px(p[0]), y: py(p[1]))
                        if i == 0 { c.move(to: q) } else { c.addLine(to: q) }
                    }
                    c.closePath()
                    c.drawPath(using: .fillStroke)
                    continue
                }
                c.setFillColor(ColorZona.cg(z.color))
                let salto = max(1, z.asientos.count / 1500)
                var i = 0
                while i < z.asientos.count {
                    let a = z.asientos[i]
                    c.fill(CGRect(x: px(a.x) - punto / 2, y: py(a.y) - punto / 2, width: punto, height: punto))
                    i += salto
                }
            }
        }
    }

    /// La misma silueta desde el resumen del servidor: cada zona es su contorno relleno con su color.
    static func dibujar(_ resumen: ResumenMapa, tam: CGSize = CGSize(width: 240, height: 160)) -> UIImage {
        var minX = Double.greatestFiniteMagnitude
        var minY = Double.greatestFiniteMagnitude
        var maxX = -Double.greatestFiniteMagnitude
        var maxY = -Double.greatestFiniteMagnitude
        func incluir(_ x: Double, _ y: Double) {
            minX = min(minX, x)
            minY = min(minY, y)
            maxX = max(maxX, x)
            maxY = max(maxY, y)
        }
        for z in resumen.zonas { for p in z.contorno where p.count >= 2 { incluir(p[0], p[1]) } }
        if let e = resumen.escenario {
            incluir(e.x, e.y)
            incluir(e.x + e.ancho, e.y + (e.fondo ?? 20))
        }
        let ancho = max(maxX - minX, 1)
        let alto = max(maxY - minY, 1)
        let margen: CGFloat = 12
        let escala = min((tam.width - margen * 2) / CGFloat(ancho), (tam.height - margen * 2) / CGFloat(alto))
        let origenX = (tam.width - CGFloat(ancho) * escala) / 2 - CGFloat(minX) * escala
        let origenY = (tam.height - CGFloat(alto) * escala) / 2 - CGFloat(minY) * escala
        func px(_ x: Double) -> CGFloat { origenX + CGFloat(x) * escala }
        func py(_ y: Double) -> CGFloat { origenY + CGFloat(y) * escala }
        let formato = UIGraphicsImageRendererFormat.default()
        formato.scale = 2
        formato.opaque = true
        return UIGraphicsImageRenderer(size: tam, format: formato).image { (contexto: UIGraphicsImageRendererContext) in
            let c = contexto.cgContext
            UIColor(BtTemas.noche.surface1).setFill()
            c.fill(CGRect(origin: .zero, size: tam))
            if let e = resumen.escenario {
                let r = CGRect(x: px(e.x), y: py(e.y), width: CGFloat(e.ancho) * escala, height: CGFloat(e.fondo ?? 20) * escala)
                UIColor(BtTemas.noche.gold).withAlphaComponent(0.85).setFill()
                UIBezierPath(roundedRect: r, cornerRadius: 3).fill()
            }
            for z in resumen.zonas {
                c.setFillColor(ColorZona.cg(z.color, opacidad: 0.85))
                c.beginPath()
                for (i, p) in z.contorno.enumerated() where p.count >= 2 {
                    let q = CGPoint(x: px(p[0]), y: py(p[1]))
                    if i == 0 { c.move(to: q) } else { c.addLine(to: q) }
                }
                c.closePath()
                c.fillPath()
            }
        }
    }

    /// Dibuja la silueta: puntos de butacas del color de su zona, contornos de las zonas de pie y una barra para el escenario.
    static func dibujar(_ doc: MapaDoc, tam: CGSize = CGSize(width: 240, height: 160)) -> UIImage {
        let l = MotorMapa.limites(doc, relleno: 20)
        let margen: CGFloat = 12
        let ancho = CGFloat(l.ancho)
        let alto = CGFloat(l.alto)
        let escala = min((tam.width - margen * 2) / ancho, (tam.height - margen * 2) / alto)
        let origenX = (tam.width - ancho * escala) / 2 - CGFloat(l.minX) * escala
        let origenY = (tam.height - alto * escala) / 2 - CGFloat(l.minY) * escala
        func px(_ x: Double) -> CGFloat { origenX + CGFloat(x) * escala }
        func py(_ y: Double) -> CGFloat { origenY + CGFloat(y) * escala }
        let formato = UIGraphicsImageRendererFormat.default()
        formato.scale = 2
        formato.opaque = true
        return UIGraphicsImageRenderer(size: tam, format: formato).image { (contexto: UIGraphicsImageRendererContext) in
            let c = contexto.cgContext
            UIColor(BtTemas.noche.surface1).setFill()
            c.fill(CGRect(origin: .zero, size: tam))
            if let e = doc.escenario {
                let r = CGRect(x: px(e.x), y: py(e.y), width: CGFloat(e.ancho) * escala, height: CGFloat(e.fondo ?? 20) * escala)
                UIColor(BtTemas.noche.gold).withAlphaComponent(0.85).setFill()
                UIBezierPath(roundedRect: r, cornerRadius: 3).fill()
            }
            let punto: CGFloat = max(1.1, CGFloat(doc.escala * MotorMapa.pasoButacaM) * escala * 0.7)
            for z in doc.secciones {
                c.setFillColor(ColorZona.cg(z.color))
                if z.asientos.isEmpty, let forma = z.forma, forma.count >= 3 {
                    c.setFillColor(ColorZona.cg(z.color, opacidad: 0.55))
                    c.beginPath()
                    for (i, p) in forma.enumerated() where p.count >= 2 {
                        let q = CGPoint(x: px(p[0]), y: py(p[1]))
                        if i == 0 { c.move(to: q) } else { c.addLine(to: q) }
                    }
                    c.closePath()
                    c.fillPath()
                    continue
                }
                // Con muchas butacas se dibuja una de cada n: la silueta es la misma y no cuesta nada.
                let salto = max(1, z.asientos.count / 1500)
                var i = 0
                while i < z.asientos.count {
                    let a = z.asientos[i]
                    c.fill(CGRect(x: px(a.x) - punto / 2, y: py(a.y) - punto / 2, width: punto, height: punto))
                    i += salto
                }
            }
        }
    }
}
