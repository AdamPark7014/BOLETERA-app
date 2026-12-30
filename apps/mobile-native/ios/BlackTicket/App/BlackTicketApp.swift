import SwiftUI
import UIKit

/// Black Ticket para iPhone: una sola app con un solo acceso. Según el rol de la cuenta se abre la
/// interfaz de comprador, admin, promotor, taquilla o puerta (`APP-PERFILES.md`).
@main
@MainActor
struct BlackTicketApp: App {
    @State private var sesion = SessionStore()

    init() {
        AvisoDeFallas.compartido.instalar()
        Self.pintarBarraDePestanas()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(sesion)
                // Hasta 235 % de letra (la norma pide 200 %): más allá las palabras ya no caben en el ancho de un teléfono.
                .dynamicTypeSize(...DynamicTypeSize.accessibility3)
        }
    }

    /// Barra de pestañas del comprador: negra, con filete fino, pestaña activa en dorado y las demás en gris cálido.
    /// Los íconos son plantillas del sistema (ver `CompradorRaizView`): se tiñen con estos colores, no cada uno de un color.
    private static func pintarBarraDePestanas() {
        let apariencia = UITabBarAppearance()
        apariencia.configureWithOpaqueBackground()
        apariencia.backgroundColor = UIColor(Color(hex: 0x0D0D0D))
        apariencia.shadowColor = UIColor(Color(hex: 0x2A2A2A))
        let inactivo = UIColor(Color(hex: 0x8A8378))
        let dorado = UIColor(Color(hex: 0xC4A882))
        let sobreInsignia = UIColor(Color(hex: 0x000000))
        for item in [apariencia.stackedLayoutAppearance, apariencia.inlineLayoutAppearance, apariencia.compactInlineLayoutAppearance] {
            item.normal.iconColor = inactivo
            item.normal.titleTextAttributes = [.foregroundColor: inactivo]
            item.selected.iconColor = dorado
            item.selected.titleTextAttributes = [.foregroundColor: dorado]
            item.normal.badgeBackgroundColor = dorado
            item.normal.badgeTextAttributes = [.foregroundColor: sobreInsignia]
            item.selected.badgeBackgroundColor = dorado
            item.selected.badgeTextAttributes = [.foregroundColor: sobreInsignia]
        }
        UITabBar.appearance().standardAppearance = apariencia
        UITabBar.appearance().scrollEdgeAppearance = apariencia
    }
}
