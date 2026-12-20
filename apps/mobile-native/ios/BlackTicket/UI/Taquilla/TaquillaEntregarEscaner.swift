import AVFoundation
import SwiftUI
import UIKit
import Vision
import VisionKit

// T9 · Entregar con la cámara. Una pantalla completa que lee el QR de una orden («<web>/orders/<publicId>», «RCP-…» u
// «ORD-…») o de un boleto y se lo entrega a Entregar como texto; Entregar lo entiende (`TaquillaEscaneo`) y busca la orden.
// Aquí no se valida ni se decide nada: solo se lee.
//
// Estados completos, todos con salida: preparando, leyendo, sin permiso de cámara (con «Abrir Ajustes»), sin lector en este
// aparato (el simulador, un equipo sin cámara) y lector apagado a media lectura (con «Intentar otra vez»).
// El permiso se pide con el diálogo del sistema la primera vez; el texto del permiso está en `Info.plist`
// (`NSCameraUsageDescription`).

// MARK: Estado del lector

enum TaquillaEscanerEstado: Equatable {
    /// Revisando si hay lector y pidiendo el permiso.
    case preparando
    /// Leyendo.
    case lista
    /// La persona negó la cámara (o el aparato la restringe): hay que ir a Ajustes.
    case sinPermiso
    /// Este aparato no tiene el lector (simulador, sin cámara o restringido por el sistema).
    case noDisponible
    /// El lector se apagó mientras leía.
    case fallo
}

enum TaquillaEscanerReglas {
    /// El estado a partir de lo que dice el sistema. Sin llamar al sistema: se prueba con valores sueltos.
    /// `.notDetermined` todavía no es un «no»: se pide el permiso (`preparando`).
    static func estado(
        autorizacion: AVAuthorizationStatus,
        soportado: Bool,
        disponible: Bool
    ) -> TaquillaEscanerEstado {
        if !soportado { return .noDisponible }
        switch autorizacion {
        case .authorized:
            return disponible ? .lista : .noDisponible
        case .notDetermined:
            return .preparando
        case .denied, .restricted:
            return .sinPermiso
        @unknown default:
            return .noDisponible
        }
    }

    /// Los códigos que se leen: QR (órdenes y boletos de la web y de la app) y los códigos de barras de un boleto impreso.
    static let simbologias: [VNBarcodeSymbology] = [.qr, .code128, .ean13]
}

// MARK: Pantalla del lector

/// El lector a pantalla completa. `alLeer` recibe el texto del primer código; quien lo abrió cierra la pantalla.
/// «Cerrar» siempre está a la vista, también sin permiso o sin lector.
@MainActor
struct TaquillaEntregarEscaner: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let alLeer: (String) -> Void

    @State private var estado: TaquillaEscanerEstado = .preparando
    @State private var yaLeyo = false

    var body: some View {
        let c: BtColores = piel.bt
        ZStack {
            c.canvas.ignoresSafeArea()
            contenido(c)
        }
        .overlay(alignment: .top) { barraSuperior }
        .accessibilityIdentifier(TaquillaEntregarIds.escaner)
        .task { await preparar() }
    }

    // MARK: Piezas

    @ViewBuilder
    private func contenido(_ c: BtColores) -> some View {
        switch estado {
        case .preparando:
            VStack(spacing: BtEspacio.s3) {
                ProgressView().controlSize(.large).tint(c.text2)
                Text("Abriendo la cámara…")
                    .btRol(BtLetra.body)
                    .foregroundStyle(c.text2)
            }
            .accessibilityElement(children: .combine)
        case .lista:
            camara
        case .sinPermiso:
            mensaje(
                c,
                icono: "ph_camera",
                titulo: "La cámara está apagada",
                detalle: "Para escanear, activa la cámara de Black Ticket en Ajustes. Mientras tanto, escribe el folio.",
                primario: ("Abrir Ajustes", "ph_lock", { abrirAjustes() })
            )
        case .noDisponible:
            mensaje(
                c,
                icono: "ph_prohibit",
                titulo: "Aquí no se puede escanear",
                detalle: "Este aparato no puede usar la cámara para leer códigos. Escribe el folio, el nombre o el correo.",
                primario: nil
            )
        case .fallo:
            mensaje(
                c,
                icono: "ph_warning",
                titulo: "La cámara se apagó",
                detalle: "Inténtalo otra vez. Si sigue igual, escribe el folio.",
                primario: ("Intentar otra vez", "ph_arrow_clockwise", { Task { await preparar() } })
            )
        }
    }

    /// La cámara a pantalla completa, con una guía cuadrada y la instrucción abajo. El texto va sobre vidrio oscuro: sobre la
    /// imagen siempre se ve igual en Noche y en Marfil.
    private var camara: some View {
        let noche: BtColores = BtTemas.noche
        return ZStack {
            TaquillaEscanerCamara(alLeer: { (texto: String) -> Bool in leer(texto) }, alFallar: { estado = .fallo })
                .ignoresSafeArea()
                .accessibilityLabel("Cámara para escanear el código de la orden o del boleto")
            RoundedRectangle(cornerRadius: BtRadio.lg, style: .continuous)
                .stroke(noche.goldSoft, lineWidth: 3)
                .aspectRatio(1, contentMode: .fit)
                .frame(maxWidth: 300)
                .padding(.horizontal, BtEspacio.s10)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
        .overlay(alignment: .bottom) {
            Text("Apunta al código QR de la orden o del boleto")
                .btRol(BtLetra.bodyStrong)
                .foregroundStyle(noche.text1)
                .multilineTextAlignment(.center)
                .padding(.horizontal, BtEspacio.s5)
                .padding(.vertical, BtEspacio.s3)
                .btVidrio(radio: BtRadio.md)
                .padding(.horizontal, BtEspacio.margen)
                .padding(.bottom, BtEspacio.s8)
        }
    }

    /// Un estado con salida: ícono, título, explicación y, si ayuda, una acción; siempre «Escribir el folio».
    private func mensaje(
        _ c: BtColores,
        icono: String,
        titulo: String,
        detalle: String,
        primario: (String, String, () -> Void)?
    ) -> some View {
        VStack(spacing: BtEspacio.s3) {
            IconoBT(icono, tam: BtTamano.iconoVacio)
                .foregroundStyle(c.text2)
            Text(titulo)
                .btRol(BtLetra.headline)
                .foregroundStyle(c.text1)
                .multilineTextAlignment(.center)
            Text(detalle)
                .btRol(BtLetra.body)
                .foregroundStyle(c.text2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            VStack(spacing: BtEspacio.s2) {
                if let primario {
                    TaquillaEntregarBoton(titulo: primario.0, icono: primario.1, tipo: .principal, accion: primario.2)
                }
                TaquillaEntregarBoton(
                    titulo: "Escribir el folio",
                    icono: "ph_magnifying_glass",
                    tipo: primario == nil ? .principal : .secundario
                ) {
                    cerrar()
                }
                .accessibilityIdentifier(TaquillaEntregarIds.escanerEscribir)
            }
            .padding(.top, BtEspacio.s2)
            .frame(maxWidth: 420)
        }
        .padding(.horizontal, BtEspacio.margenForma)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .contain)
    }

    /// El título y «Cerrar»: sobre vidrio, para que se lea con la cámara de fondo. 56 pt de zona táctil.
    private var barraSuperior: some View {
        let noche: BtColores = BtTemas.noche
        return HStack(spacing: BtEspacio.s3) {
            Text("Escanear código")
                .btRol(BtLetra.headline)
                .foregroundStyle(noche.text1)
                .accessibilityAddTraits(.isHeader)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button {
                cerrar()
            } label: {
                HStack(spacing: BtEspacio.s1) {
                    IconoBT("ph_x", tam: 20)
                    Text("Cerrar").btRol(BtLetra.bodyStrong)
                }
                .foregroundStyle(noche.text1)
                .padding(.horizontal, BtEspacio.s4)
                .frame(minHeight: BtTamano.campo)
                .btVidrio()
                .contentShape(Capsule())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel("Cerrar")
            .accessibilityIdentifier(TaquillaEntregarIds.escanerCerrar)
        }
        .padding(.horizontal, BtEspacio.margen)
        .padding(.top, BtEspacio.s2)
    }

    // MARK: Lógica

    /// Lo leído se entrega una sola vez; el resto de los cuadros con el mismo código se ignoran.
    private func leer(_ texto: String) -> Bool {
        if yaLeyo { return true }
        yaLeyo = true
        Haptica.exito()
        alLeer(texto)
        return true
    }

    private func preparar() async {
        estado = .preparando
        yaLeyo = false
        let soportado: Bool = DataScannerViewController.isSupported
        if !soportado {
            estado = .noDisponible
            return
        }
        var autorizacion: AVAuthorizationStatus = AVCaptureDevice.authorizationStatus(for: .video)
        if autorizacion == .notDetermined {
            _ = await AVCaptureDevice.requestAccess(for: .video)
            autorizacion = AVCaptureDevice.authorizationStatus(for: .video)
        }
        estado = TaquillaEscanerReglas.estado(
            autorizacion: autorizacion,
            soportado: soportado,
            disponible: DataScannerViewController.isAvailable
        )
    }

    private func abrirAjustes() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url)
    }
}

// MARK: Cámara (VisionKit)

/// `DataScannerViewController` dentro de SwiftUI. `alLeer` devuelve `true` cuando ya atendió el código; un código que sigue a
/// la vista no se entrega dos veces. Si la cámara se vuelve inservible, `alFallar`.
@MainActor
struct TaquillaEscanerCamara: UIViewControllerRepresentable {
    let alLeer: (String) -> Bool
    let alFallar: () -> Void

    func makeCoordinator() -> Coordinador {
        return Coordinador()
    }

    func makeUIViewController(context: Context) -> TaquillaEscanerControlador {
        let controlador = TaquillaEscanerControlador()
        context.coordinator.alLeer = alLeer
        context.coordinator.alFallar = alFallar
        controlador.coordinador = context.coordinator
        return controlador
    }

    func updateUIViewController(_ controlador: TaquillaEscanerControlador, context: Context) {
        context.coordinator.alLeer = alLeer
        context.coordinator.alFallar = alFallar
    }

    static func dismantleUIViewController(_ controlador: TaquillaEscanerControlador, coordinator: Coordinador) {
        controlador.detener()
    }

    @MainActor
    final class Coordinador: NSObject, DataScannerViewControllerDelegate {
        var alLeer: ((String) -> Bool)?
        var alFallar: (() -> Void)?
        /// Códigos ya entregados que siguen a la vista.
        private var entregados = Set<UUID>()

        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            procesar(allItems)
        }

        func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem) {
            procesar([item])
        }

        func dataScanner(_ dataScanner: DataScannerViewController, didRemove removedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            for item in removedItems { entregados.remove(item.id) }
        }

        func dataScanner(_ dataScanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
            fallo()
        }

        func fallo() {
            Task { @MainActor [weak self] in
                self?.alFallar?()
            }
        }

        private func procesar(_ items: [RecognizedItem]) {
            guard let leer = alLeer else { return }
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

/// Contenedor del lector: el `DataScannerViewController` solo arranca cuando la vista ya apareció.
final class TaquillaEscanerControlador: UIViewController {
    weak var coordinador: TaquillaEscanerCamara.Coordinador?
    private var escaner: DataScannerViewController?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.clear
        let tipos: Set<DataScannerViewController.RecognizedDataType> = [
            .barcode(symbologies: TaquillaEscanerReglas.simbologias)
        ]
        let nuevo = DataScannerViewController(
            recognizedDataTypes: tipos,
            qualityLevel: .balanced,
            recognizesMultipleItems: false,
            isHighFrameRateTrackingEnabled: false,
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
