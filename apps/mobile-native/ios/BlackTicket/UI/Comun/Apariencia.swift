import Observation
import SwiftUI

/// Cómo quiere ver la app quien la usa. Solo cuenta en las pieles que traen claro y oscuro (hoy, el admin).
enum ModoApariencia: String, CaseIterable, Identifiable {
    case automatico = "auto"
    case claro = "claro"
    case oscuro = "oscuro"

    var id: String { rawValue }

    var etiqueta: String {
        switch self {
        case .automatico: return "Automática"
        case .claro: return "Clara"
        case .oscuro: return "Oscura"
        }
    }

    var detalle: String {
        switch self {
        case .automatico: return "Sigue el modo de tu teléfono"
        case .claro: return "Fondo claro, como de día"
        case .oscuro: return "Fondo oscuro, para el evento de noche"
        }
    }

    static func deClave(_ clave: String?) -> ModoApariencia {
        ModoApariencia.allCases.first { $0.rawValue == clave } ?? .automatico
    }

    /// ¿Se ve oscuro ahora? `sistemaOscuro` es el modo del teléfono, para el modo automático.
    func resolverOscuro(sistemaOscuro: Bool) -> Bool {
        switch self {
        case .automatico: return sistemaOscuro
        case .claro: return false
        case .oscuro: return true
        }
    }

    /// Esquema que se le pide a iOS: `nil` en automático (manda el teléfono).
    var esquemaForzado: ColorScheme? {
        switch self {
        case .automatico: return nil
        case .claro: return .light
        case .oscuro: return .dark
        }
    }
}

/// Preferencia de apariencia, guardada en `UserDefaults` (no es un secreto). `modo` es observable: al cambiarlo,
/// la piel de cada perfil se recalcula sola (`ModificadorPiel`).
@Observable
final class Apariencia {
    static let compartida = Apariencia()
    static let clave = "apariencia"

    private(set) var modo: ModoApariencia
    /// ¿La persona ya eligió una apariencia? Sin elegir, el comprador se ve en Noche (la marca) y no sigue al teléfono.
    private(set) var eligio: Bool

    /// Pantallas a la vista con un arte oscuro bajo el reloj: mientras haya una, la hora y la batería van claras.
    private var artesBajoElReloj: Set<UUID> = []
    var horaSobreArte: Bool { !artesBajoElReloj.isEmpty }

    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        self.modo = ModoApariencia.deClave(defaults.string(forKey: Apariencia.clave))
        self.eligio = defaults.string(forKey: Apariencia.clave) != nil
    }

    func elegir(_ nuevo: ModoApariencia) {
        defaults.set(nuevo.rawValue, forKey: Apariencia.clave)
        modo = nuevo
        eligio = true
    }

    func arteBajoElReloj(_ id: UUID, _ activo: Bool) {
        guard artesBajoElReloj.contains(id) != activo else { return }
        if activo { artesBajoElReloj.insert(id) } else { artesBajoElReloj.remove(id) }
    }

    /// El modo que cuenta para un perfil: el elegido; y, si nadie eligió, Noche para el comprador (`.oscuro`) y
    /// Automática para el admin.
    func modoEfectivo(para perfil: Perfil) -> ModoApariencia {
        if perfil == .comprador && !eligio { return .oscuro }
        return modo
    }
}

/// Aplica la piel de un perfil: colores, acento y esquema claro u oscuro. Para el admin respeta la preferencia
/// de Apariencia (Automática / Clara / Oscura); los demás perfiles son fijos por diseño.
struct ModificadorPiel: ViewModifier {
    let perfil: Perfil
    @Environment(\.colorScheme) private var esquemaDelSistema

    func body(content: Content) -> some View {
        let variantes = Pieles.tieneVariantes(perfil)
        let modo = Apariencia.compartida.modoEfectivo(para: perfil)
        // Con la hora clara forzada, el entorno ya no dice cómo está el teléfono: el comprador lo lee de la pantalla.
        let delTelefono: Bool = perfil == .comprador
            ? UIScreen.main.traitCollection.userInterfaceStyle == .dark : esquemaDelSistema == .dark
        let oscuro = variantes ? modo.resolverOscuro(sistemaOscuro: delTelefono) : Pieles.de(perfil).oscura
        let piel = Pieles.de(perfil, oscuro: oscuro)
        // Manda la raíz: un `preferredColorScheme` de más adentro se pierde cuando la persona eligió «Clara».
        let horaClara: Bool = perfil == .comprador && !oscuro && Apariencia.compartida.horaSobreArte
        let forzado: ColorScheme? = horaClara ? .dark : (variantes ? modo.esquemaForzado : piel.esquema)
        content
            .environment(\.piel, piel)
            .tint(piel.acento)
            .transformEnvironment(\.colorScheme) { (esquema: inout ColorScheme) in
                // La ventana puede ir en oscuro solo por el reloj; lo de adentro sigue con la piel elegida.
                if perfil == .comprador { esquema = oscuro ? .dark : .light }
            }
            .preferredColorScheme(forzado)
    }
}

/// Avisa a la raíz que hay un arte oscuro bajo el reloj mientras la pantalla está a la vista.
private struct HoraSobreArte: ViewModifier {
    let activo: Bool
    @State private var id = UUID()
    @State private var aLaVista = false

    func body(content: Content) -> some View {
        content
            .onAppear {
                aLaVista = true
                Apariencia.compartida.arteBajoElReloj(id, activo)
            }
            .onDisappear {
                aLaVista = false
                Apariencia.compartida.arteBajoElReloj(id, false)
            }
            .onChange(of: activo) { (_: Bool, nuevo: Bool) in
                if aLaVista { Apariencia.compartida.arteBajoElReloj(id, nuevo) }
            }
    }
}

extension View {
    func horaSobreArte(_ activo: Bool) -> some View { modifier(HoraSobreArte(activo: activo)) }
}
