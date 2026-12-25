import SafariServices
import SwiftUI
import UIKit

/// Vibraciones. Llamar desde la interfaz o desde un modelo con `@MainActor`.
@MainActor
enum Haptica {
    static func exito() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
    static func aviso() { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
    static func error() { UINotificationFeedbackGenerator().notificationOccurred(.error) }
    static func toque(_ estilo: UIImpactFeedbackGenerator.FeedbackStyle = .light) {
        UIImpactFeedbackGenerator(style: estilo).impactOccurred()
    }

    /// Varios golpes seguidos: sirve para que «rechazado» se sienta distinto a «pase».
    static func golpes(_ cantidad: Int, estilo: UIImpactFeedbackGenerator.FeedbackStyle = .heavy, cada milisegundos: Int = 120) {
        Task { @MainActor in
            for i in 0..<max(1, cantidad) {
                UIImpactFeedbackGenerator(style: estilo).impactOccurred()
                if i < cantidad - 1 {
                    try? await Task.sleep(nanoseconds: UInt64(milisegundos) * 1_000_000)
                }
            }
        }
    }
}

/// Sube el brillo al máximo mientras un código está en pantalla y lo devuelve al salir.
/// Un lector de puerta con la pantalla al 20 % y sol de lado no lee.
@MainActor
enum Brillo {
    private static var original: CGFloat?
    private static var usos = 0

    private static var pantalla: UIScreen? {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first?.screen
    }

    static func maximo() {
        usos += 1
        guard let pantalla else { return }
        if original == nil { original = pantalla.brightness }
        pantalla.brightness = 1.0
    }

    static func restaurar() {
        usos = max(0, usos - 1)
        guard usos == 0, let pantalla, let anterior = original else { return }
        pantalla.brightness = anterior
        original = nil
    }
}

/// Abre una página web dentro de la app (pago del banco, avisos legales). Sin salir a Safari.
struct VistaSafari: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController {
        SFSafariViewController(url: url)
    }

    func updateUIViewController(_ uiViewController: SFSafariViewController, context: Context) {}
}

/// Enlace a una página web que se abre en una hoja dentro de la app, no en Safari. Safari en hoja solo admite http y https:
/// con cualquier otra dirección se queda el texto, sin enlace.
struct EnlaceDentro<Etiqueta: View>: View {
    let url: URL
    @ViewBuilder let etiqueta: () -> Etiqueta
    @State private var abierto = false

    var body: some View {
        if ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
            Button { abierto = true } label: { etiqueta() }
                .buttonStyle(.plain)
                .accessibilityAddTraits(.isLink)
                .sheet(isPresented: $abierto) {
                    VistaSafari(url: url).ignoresSafeArea()
                }
        } else {
            etiqueta()
        }
    }
}

/// Hoja para compartir texto, archivos o ligas con el menú nativo.
struct HojaCompartir: UIViewControllerRepresentable {
    let elementos: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: elementos, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

/// Versión de la app para el pie del perfil: «1.0 (12)».
enum VersionApp {
    static var texto: String {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "1.0"
        let build = info?["CFBundleVersion"] as? String ?? "1"
        return "\(version) (\(build))"
    }
}
