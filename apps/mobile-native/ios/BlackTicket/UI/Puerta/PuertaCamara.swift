import AVFoundation
import SwiftUI
import UIKit
import Vision
import VisionKit

// Cámara de la PUERTA: lector de QR con VisionKit (`DataScannerViewController`) y, si no está
// disponible (simulador, equipo sin soporte o error al arrancar), un lector con AVFoundation.
// Ninguno de los dos valida nada: solo entregan el texto leído; el servidor decide si el boleto pasa.

// MARK: Permiso de la cámara

enum PermisoCamaraPuerta {
    case noDeterminado
    case permitido
    case negado

    static var actual: PermisoCamaraPuerta {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return .permitido
        case .notDetermined: return .noDeterminado
        default: return .negado
        }
    }

    /// Pide el permiso (la primera vez) y devuelve cómo quedó.
    static func pedir() async -> PermisoCamaraPuerta {
        _ = await AVCaptureDevice.requestAccess(for: .video)
        return actual
    }

    /// Abre los Ajustes de la app, donde se puede dar el permiso si ya se negó.
    @MainActor
    static func abrirAjustes() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url)
    }
}

// MARK: Linterna

/// La linterna es del dispositivo, no del lector: sirve igual con VisionKit que con AVFoundation.
@MainActor
enum LinternaPuerta {
    static var disponible: Bool {
        AVCaptureDevice.default(for: .video)?.hasTorch ?? false
    }

    static func poner(_ encendida: Bool) {
        guard let dispositivo = AVCaptureDevice.default(for: .video), dispositivo.hasTorch else { return }
        do {
            try dispositivo.lockForConfiguration()
            // Si `setTorchModeOn` falla (linterna caliente o no disponible) el candado se suelta igual.
            defer { dispositivo.unlockForConfiguration() }
            if encendida {
                try dispositivo.setTorchModeOn(level: 1.0)
            } else {
                dispositivo.torchMode = .off
            }
        } catch {
            // Sin linterna no pasa nada grave: se sigue escaneando.
        }
    }
}

// MARK: Zoom y enfoque (P5)

/// Zoom y enfoque de la cámara trasera, a mano: el QR de un boleto en una pantalla lejana o con poca luz se lee mejor con
/// zoom, y un toque sobre la imagen vuelve a enfocar. Usa el mismo dispositivo que la linterna y que los dos lectores.
enum ControlCamaraPuerta {
    private static var dispositivo: AVCaptureDevice? {
        AVCaptureDevice.default(for: .video)
    }

    /// El zoom más grande que esta cámara ofrece (1 si no hay cámara).
    static var zoomMaximo: CGFloat {
        guard let d = dispositivo else { return 1 }
        return ReglasCamaraPuerta.limitarZoom(d.maxAvailableVideoZoomFactor, minimo: 1, maximo: ReglasCamaraPuerta.zoomMaximoOfrecido)
    }

    /// Pone el zoom pedido (dentro de lo que la cámara admite) y devuelve el que quedó.
    @discardableResult
    static func ponerZoom(_ pedido: CGFloat) -> CGFloat {
        guard let d = dispositivo else { return 1 }
        let zoom = ReglasCamaraPuerta.limitarZoom(pedido, minimo: d.minAvailableVideoZoomFactor, maximo: d.maxAvailableVideoZoomFactor)
        do {
            try d.lockForConfiguration()
            defer { d.unlockForConfiguration() }
            d.videoZoomFactor = zoom
            return zoom
        } catch {
            return d.videoZoomFactor
        }
    }

    /// Enfoca y expone en un punto de interés (0…1, ya girado para el sensor). Pasado un momento vuelve al enfoque continuo.
    static func enfocar(en punto: CGPoint) {
        guard let d = dispositivo else { return }
        do {
            try d.lockForConfiguration()
            defer { d.unlockForConfiguration() }
            if d.isFocusPointOfInterestSupported { d.focusPointOfInterest = punto }
            if d.isFocusModeSupported(.autoFocus) { d.focusMode = .autoFocus }
            if d.isExposurePointOfInterestSupported { d.exposurePointOfInterest = punto }
            if d.isExposureModeSupported(.autoExpose) { d.exposureMode = .autoExpose }
        } catch {
            return
        }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            guard let d2 = AVCaptureDevice.default(for: .video) else { return }
            do {
                try d2.lockForConfiguration()
                defer { d2.unlockForConfiguration() }
                if d2.isFocusModeSupported(.continuousAutoFocus) { d2.focusMode = .continuousAutoFocus }
                if d2.isExposureModeSupported(.continuousAutoExposure) { d2.exposureMode = .continuousAutoExposure }
            } catch {
                return
            }
        }
    }

    /// Cómo está girada la pantalla ahora: decide de qué lado cae un toque sobre la imagen.
    @MainActor
    static var orientacion: OrientacionDeVisor {
        let escenas: [UIWindowScene] = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let actual: UIInterfaceOrientation = escenas.first?.interfaceOrientation ?? UIInterfaceOrientation.portrait
        switch actual {
        case .landscapeRight: return .horizontalDerecha
        case .landscapeLeft: return .horizontalIzquierda
        case .portraitUpsideDown: return .invertida
        default: return .vertical
        }
    }
}

// MARK: Qué lector usar

enum SoportePuertaCamara {
    /// VisionKit solo sirve con cámara, equipo compatible y permiso. Se revisa cada vez.
    @MainActor
    static var visionKitDisponible: Bool {
        DataScannerViewController.isSupported && DataScannerViewController.isAvailable
    }
}

// MARK: VisionKit

/// Cámara con `DataScannerViewController`. `habilitado = false` pausa la lectura (mientras se valida
/// un boleto). `alLeer` devuelve `true` cuando la lectura ya se atendió; si devuelve `false` se vuelve a
/// intentar con el siguiente cuadro. Un mismo código que sigue en pantalla no se entrega dos veces.
@MainActor
struct CamaraVisionKit: UIViewControllerRepresentable {
    let habilitado: Bool
    let alLeer: (String) -> Bool
    let alFallar: () -> Void

    func makeCoordinator() -> Coordinador {
        Coordinador()
    }

    func makeUIViewController(context: Context) -> ControladorVisionKit {
        let controlador = ControladorVisionKit()
        controlador.coordinador = context.coordinator
        context.coordinator.alLeer = alLeer
        context.coordinator.alFallar = alFallar
        context.coordinator.habilitado = habilitado
        return controlador
    }

    func updateUIViewController(_ controlador: ControladorVisionKit, context: Context) {
        context.coordinator.alLeer = alLeer
        context.coordinator.alFallar = alFallar
        context.coordinator.actualizarHabilitado(habilitado)
    }

    static func dismantleUIViewController(_ controlador: ControladorVisionKit, coordinator: Coordinador) {
        controlador.detener()
    }

    // MARK: Coordinador

    @MainActor
    final class Coordinador: NSObject, DataScannerViewControllerDelegate {
        var alLeer: ((String) -> Bool)?
        var alFallar: (() -> Void)?
        var habilitado = true

        /// Códigos que ya se entregaron y siguen a la vista: no se vuelven a mandar mientras no se quiten.
        private var entregados = Set<UUID>()
        private var ultimos: [RecognizedItem] = []

        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            ultimos = allItems
            procesar(allItems)
        }

        func dataScanner(_ dataScanner: DataScannerViewController, didUpdate updatedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            ultimos = allItems
            procesar(allItems)
        }

        func dataScanner(_ dataScanner: DataScannerViewController, didRemove removedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            ultimos = allItems
            for item in removedItems {
                entregados.remove(item.id)
            }
        }

        func dataScanner(_ dataScanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
            fallo()
        }

        /// Al volver a habilitarse, lo que ya estaba a la vista se revisa otra vez (un boleto que llegó
        /// mientras se validaba el anterior no debe quedarse sin leer).
        func actualizarHabilitado(_ nuevo: Bool) {
            let antes = habilitado
            habilitado = nuevo
            if nuevo && !antes {
                // Fuera de la actualización de la vista: leer cambia el estado del modelo.
                Task { @MainActor [weak self] in
                    guard let self = self else { return }
                    self.procesar(self.ultimos)
                }
            }
        }

        func fallo() {
            Task { @MainActor [weak self] in
                self?.alFallar?()
            }
        }

        private func procesar(_ items: [RecognizedItem]) {
            guard habilitado, let leer = alLeer else { return }
            for item in items {
                guard case .barcode(let codigo) = item, let valor = codigo.payloadStringValue else { continue }
                if entregados.contains(item.id) { continue }
                if leer(valor) {
                    entregados.insert(item.id)
                    break
                }
            }
        }
    }
}

/// Contenedor del lector: el `DataScannerViewController` solo se arranca cuando la vista ya apareció.
final class ControladorVisionKit: UIViewController {
    weak var coordinador: CamaraVisionKit.Coordinador?
    private var escaner: DataScannerViewController?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let tipos: Set<DataScannerViewController.RecognizedDataType> = [.barcode(symbologies: [.qr])]
        let nuevo = DataScannerViewController(
            recognizedDataTypes: tipos,
            qualityLevel: .balanced,
            recognizesMultipleItems: false,
            isHighFrameRateTrackingEnabled: true,
            isPinchToZoomEnabled: true,
            isGuidanceEnabled: false,
            isHighlightingEnabled: true
        )
        nuevo.delegate = coordinador
        addChild(nuevo)
        nuevo.view.frame = view.bounds
        nuevo.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(nuevo.view)
        nuevo.didMove(toParent: self)
        escaner = nuevo
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        iniciar()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        detener()
    }

    func iniciar() {
        guard let escaner = escaner, !escaner.isScanning else { return }
        do {
            try escaner.startScanning()
        } catch {
            coordinador?.fallo()
        }
    }

    func detener() {
        escaner?.stopScanning()
    }
}

// MARK: AVFoundation (respaldo)

/// Lector de respaldo: `AVCaptureSession` + `AVCaptureMetadataOutput` para QR. Lee cada cuadro, así que
/// el anti-rebote del modelo es lo que evita mandar el mismo boleto una y otra vez.
@MainActor
struct CamaraAV: UIViewRepresentable {
    let habilitado: Bool
    let alLeer: (String) -> Bool
    let alFallar: () -> Void

    func makeUIView(context: Context) -> VistaPreviaQRPuerta {
        let vista = VistaPreviaQRPuerta()
        vista.lector.alLeer = alLeer
        vista.lector.alFallar = alFallar
        vista.lector.habilitado = habilitado
        vista.arrancar()
        return vista
    }

    func updateUIView(_ vista: VistaPreviaQRPuerta, context: Context) {
        vista.lector.alLeer = alLeer
        vista.lector.alFallar = alFallar
        vista.lector.habilitado = habilitado
    }

    static func dismantleUIView(_ vista: VistaPreviaQRPuerta, coordinator: ()) {
        vista.detener()
    }
}

/// Vista cuya capa es la vista previa de la cámara.
final class VistaPreviaQRPuerta: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }

    let lector = LectorQRPuerta()

    private var capaPrevia: AVCaptureVideoPreviewLayer? {
        layer as? AVCaptureVideoPreviewLayer
    }

    func arrancar() {
        backgroundColor = .black
        guard lector.configurar() else {
            Task { @MainActor [weak self] in
                self?.lector.alFallar?()
            }
            return
        }
        capaPrevia?.session = lector.sesion
        capaPrevia?.videoGravity = .resizeAspectFill
        lector.iniciar()
    }

    func detener() {
        lector.detener()
    }
}

final class LectorQRPuerta: NSObject, AVCaptureMetadataOutputObjectsDelegate {
    let sesion = AVCaptureSession()
    var alLeer: ((String) -> Bool)?
    var alFallar: (() -> Void)?
    var habilitado = true

    private let cola = DispatchQueue(label: "mx.boletera.puerta.camara")
    private var configurada = false

    /// Arma la sesión. `false` si no hay cámara o no se puede leer QR (p. ej. el simulador).
    func configurar() -> Bool {
        if configurada { return true }
        guard let dispositivo = AVCaptureDevice.default(for: .video),
              let entrada = try? AVCaptureDeviceInput(device: dispositivo) else { return false }
        let salida = AVCaptureMetadataOutput()
        sesion.beginConfiguration()
        defer { sesion.commitConfiguration() }
        guard sesion.canAddInput(entrada), sesion.canAddOutput(salida) else { return false }
        sesion.addInput(entrada)
        sesion.addOutput(salida)
        guard salida.availableMetadataObjectTypes.contains(.qr) else { return false }
        salida.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
        salida.metadataObjectTypes = [.qr]
        configurada = true
        return true
    }

    func iniciar() {
        let sesionLocal = sesion
        cola.async {
            if !sesionLocal.isRunning { sesionLocal.startRunning() }
        }
    }

    func detener() {
        let sesionLocal = sesion
        cola.async {
            if sesionLocal.isRunning { sesionLocal.stopRunning() }
        }
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard habilitado, let leer = alLeer else { return }
        for objeto in metadataObjects {
            guard let codigo = objeto as? AVMetadataMachineReadableCodeObject,
                  let valor = codigo.stringValue else { continue }
            if leer(valor) { break }
        }
    }
}

// MARK: Marco de esquinas

/// Cuatro esquinas redondeadas que enmarcan donde apuntar el QR.
struct MarcoEsquinasPuerta: Shape {
    var radio: CGFloat = 28
    var largo: CGFloat = 44

    func path(in rect: CGRect) -> Path {
        var p = Path()
        let r = radio
        let l = largo

        // Arriba a la izquierda.
        p.move(to: CGPoint(x: rect.minX, y: rect.minY + l))
        p.addLine(to: CGPoint(x: rect.minX, y: rect.minY + r))
        p.addQuadCurve(to: CGPoint(x: rect.minX + r, y: rect.minY), control: CGPoint(x: rect.minX, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.minX + l, y: rect.minY))

        // Arriba a la derecha.
        p.move(to: CGPoint(x: rect.maxX - l, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.maxX - r, y: rect.minY))
        p.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY + r), control: CGPoint(x: rect.maxX, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + l))

        // Abajo a la derecha.
        p.move(to: CGPoint(x: rect.maxX, y: rect.maxY - l))
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - r))
        p.addQuadCurve(to: CGPoint(x: rect.maxX - r, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.maxX - l, y: rect.maxY))

        // Abajo a la izquierda.
        p.move(to: CGPoint(x: rect.minX + l, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.minX + r, y: rect.maxY))
        p.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - r), control: CGPoint(x: rect.minX, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.minX, y: rect.maxY - l))

        return p
    }
}
