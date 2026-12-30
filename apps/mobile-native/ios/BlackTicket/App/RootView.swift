import SwiftUI

/// Puerta de entrada de la app.
///
/// - Sin sesión: Entrar / Crear cuenta. No hay modo invitado: sin cuenta no hay acceso.
/// - Con sesión: la interfaz del perfil activo, con su propia piel (colores).
/// - Un 401 en cualquier llamada cierra la sesión y regresa aquí (lo hace `SessionStore`).
@MainActor
struct RootView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.scenePhase) private var fase

    /// Pestaña abierta y avisos entre pestañas del comprador. Vive aquí (y no en `CompradorRaizView`) para que
    /// también llegue a la hoja de la lista de espera, que se abre por encima de todo.
    @State private var nav = CompradorNavegacion()
    @State private var enlaceEspera: EnlaceEspera?
    /// Liga recibida antes de entrar: se abre cuando ya hay sesión.
    @State private var enlacePendiente: EnlaceEspera?

    var body: some View {
        Group {
            if sesion.debeElegirPerfil {
                ElegirPerfilView(alElegir: { (p: Perfil) in sesion.elegirPerfil(p) })
                    .transition(.opacity)
            } else if sesion.estaAutenticado {
                interfaz(para: sesion.perfilActivo)
                    .id(sesion.perfilActivo)
                    .transition(.opacity)
            } else {
                AuthFlujoView()
                    .conPiel(.comprador)
                    .transition(.opacity)
            }
        }
        .environment(\.api, sesion.api)
        .environment(nav)
        .onChange(of: pantallaAbierta, initial: true) { _, ruta in
            if let ruta { AvisoDeFallas.compartido.enPantalla(ruta) }
        }
        .animation(.easeInOut(duration: 0.2), value: sesion.estaAutenticado)
        .animation(.easeInOut(duration: 0.2), value: sesion.perfilActivo)
        .animation(.easeInOut(duration: 0.2), value: sesion.debeElegirPerfil)
        .task(id: sesion.estaAutenticado) {
            if sesion.estaAutenticado {
                await sesion.refrescarCuenta()
                abrirEnlacePendiente()
            }
        }
        .onChange(of: sesion.estaAutenticado) { _, ahora in
            // Otra cuenta no hereda la pestaña ni los avisos de la anterior.
            if !ahora {
                nav = CompradorNavegacion()
                enlaceEspera = nil
            }
        }
        .onChange(of: fase) { _, nueva in
            if nueva == .active {
                barrerPuerta()
                if sesion.estaAutenticado {
                    Task { await sesion.refrescarCuenta() }
                }
            }
        }
        // Al abrir la app: las claves de la puerta que ya vencieron (de cualquier cuenta) se borran.
        .task { barrerPuerta() }
        .onOpenURL { url in manejar(url) }
        // Aviso de una sola vez tras entrar (por ejemplo, «Tu cuenta ahora entra con Google»): se muestra y se borra.
        .sheet(item: Binding(get: { sesion.avisoUnico }, set: { sesion.avisoUnico = $0 })) { aviso in
            AvisoUnicoHoja(aviso: aviso)
                .conPiel(sesion.perfilActivo)
        }
        .sheet(item: $enlaceEspera) { enlace in
            ReclamoEsperaView(token: enlace.token)
                .environment(sesion)
                .environment(\.api, sesion.api)
                .environment(nav)
                .conPiel(.comprador)
        }
    }

    /// En qué parte de la app se está, para el aviso de fallas. El Admin dice la suya (`AdminRaizView`).
    private var pantallaAbierta: String? {
        guard sesion.estaAutenticado, !sesion.debeElegirPerfil else { return "/acceso" }
        switch sesion.perfilActivo {
        case .admin: return nil
        case .comprador: return "/comprador/" + nav.pestana.rawValue
        case .promotor, .taquilla, .puerta: return "/" + sesion.perfilActivo.rawValue.lowercased()
        }
    }

    @ViewBuilder
    private func interfaz(para perfil: Perfil) -> some View {
        switch perfil {
        case .comprador:
            CompradorRaizView().conPiel(.comprador)
        case .admin:
            AdminRaizView().conPiel(.admin)
        case .promotor:
            // El promotor se pone su piel v4 (Marfil/Noche/Automática, `conPielDePromotor()`): una piel fija aquí no le dejaba seguir al teléfono.
            PromotorRaizView()
        case .taquilla:
            // La taquilla se pone sola su piel (Marfil por omisión, Noche si se eligió: `conPielDeTaquilla()` en `TaquillaRaizView`).
            // Con una piel fija aquí, que es la ámbar y oscura de antes, el reloj de la barra de estado salía blanco sobre el fondo marfil.
            TaquillaRaizView()
        case .puerta:
            // La puerta se pone sola su piel (Noche por omisión, Marfil si se eligió: `conPielDePuerta()` en `PuertaRaizView`). Con una piel fija
            // aquí (la azul y oscura de antes) el reloj de la barra de estado salía blanco sobre el fondo marfil.
            PuertaRaizView()
        }
    }

    /// Borra las claves vencidas de la puerta y las listas sin su `meta.json`, fuera del hilo principal.
    private func barrerPuerta() {
        Task.detached(priority: .utility) { LimpiezaLocal.barrerPuerta() }
    }

    // MARK: Enlaces

    /// `boletera://espera/<token>`: lugar apartado desde la lista de espera.
    private func manejar(_ url: URL) {
        guard let enlace = EnlaceEspera(url: url) else { return }
        if sesion.estaAutenticado, sesion.perfilActivo == .comprador {
            enlaceEspera = enlace
        } else {
            enlacePendiente = enlace
        }
    }

    private func abrirEnlacePendiente() {
        guard sesion.perfilActivo == .comprador, let pendiente = enlacePendiente else { return }
        enlacePendiente = nil
        enlaceEspera = pendiente
    }
}

/// Liga de lista de espera con su token.
struct EnlaceEspera: Identifiable, Equatable {
    let token: String
    var id: String { token }

    init?(url: URL) {
        guard url.scheme?.lowercased() == "boletera", url.host?.lowercased() == "espera" else { return nil }
        let token = url.pathComponents.filter { $0 != "/" }.first ?? ""
        guard !token.isEmpty else { return nil }
        self.token = token
    }
}
