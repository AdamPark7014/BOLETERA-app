import SwiftUI
import UIKit

/// Black Ticket para iPhone: una sola app con un solo acceso. Según el rol de la cuenta se abre la
/// interfaz de comprador, admin, promotor, taquilla o puerta (`APP-PERFILES.md`).
@main
@MainActor
struct BlackTicketApp: App {
    @State private var sesion = SessionStore()

    init() {
        Self.pintarBarraDePestanas()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(sesion)
        }
    }

    /// Barra de pestañas del comprador: negra, con filete fino y letra legible. Los íconos llevan su
    /// propio color (ver `CompradorRaizView`), no se tiñen de gris.
    private static func pintarBarraDePestanas() {
        let apariencia = UITabBarAppearance()
        apariencia.configureWithOpaqueBackground()
        apariencia.backgroundColor = UIColor(Color(hex: 0x0A0A0A))
        apariencia.shadowColor = UIColor(Color(hex: 0x2A2A2A))
        let suave = UIColor(Color(hex: 0xB8B0A4))
        let activo = UIColor(Color(hex: 0xF5F2EB))
        for item in [apariencia.stackedLayoutAppearance, apariencia.inlineLayoutAppearance, apariencia.compactInlineLayoutAppearance] {
            item.normal.titleTextAttributes = [.foregroundColor: suave]
            item.selected.titleTextAttributes = [.foregroundColor: activo]
        }
        UITabBar.appearance().standardAppearance = apariencia
        UITabBar.appearance().scrollEdgeAppearance = apariencia
    }
}
