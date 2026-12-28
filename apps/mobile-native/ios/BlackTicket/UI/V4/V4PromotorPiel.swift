import SwiftUI

// La piel del promotor v4: Marfil (claro) por omisión y Noche (oscuro) o Automática si se elige en Perfil → Apariencia. Misma idea que
// `conPielDePuerta()` y `conPielDeTaquilla()`, pero con las tres opciones de `ModoApariencia` y con el tinte del evento a la mano
// (`\.v4Tinte`) para el anillo, la curva y las barras de zona.
//
// Para que «Automática» siga al teléfono, `RootView` ya no le pone al promotor la piel verde fija (`.conPiel(.promotor)` forzaba el
// esquema claro y escondía el del sistema): la raíz del promotor se pone su piel sola.

/// Los datos del promotor van en el color de su módulo: orquídea en Ventas y azul en Entradas (los de `V4Degradado`).
enum V4PromotorMatiz {
    static let ventas: Double = 291
    static let entradas: Double = 221
}

struct PielDePromotorModificador: ViewModifier {
    @Environment(\.colorScheme) private var esquemaDelSistema

    func body(content: Content) -> some View {
        let apariencia: Apariencia = Apariencia.compartida
        let modo: ModoApariencia = V4PromotorTema.modo(eligio: apariencia.eligio, elegido: apariencia.modo)
        let oscuro: Bool = modo.resolverOscuro(sistemaOscuro: esquemaDelSistema == ColorScheme.dark)
        let piel: Piel = Pieles.de(.comprador, oscuro: oscuro)
        let tinte: V4Tinte = V4Tinte(matiz: V4PromotorMatiz.ventas, oscuro: oscuro)
        return content
            .environment(\.piel, piel)
            .environment(\.v4Tinte, tinte)
            .tint(piel.acento)
            .preferredColorScheme(modo.esquemaForzado)
    }
}

/// Cambia el color de los datos de una pestaña, en claro o en oscuro según la piel ya puesta.
private struct MatizDePromotorModificador: ViewModifier {
    @Environment(\.piel) private var piel
    let matiz: Double

    func body(content: Content) -> some View {
        content.environment(\.v4Tinte, V4Tinte(matiz: matiz, oscuro: piel.oscura))
    }
}

extension View {
    func conMatizDePromotor(_ matiz: Double) -> some View { modifier(MatizDePromotorModificador(matiz: matiz)) }

    /// La piel de la app del promotor v4: Marfil por omisión, Noche o Automática si se eligió.
    func conPielDePromotor() -> some View {
        modifier(PielDePromotorModificador())
    }
}
