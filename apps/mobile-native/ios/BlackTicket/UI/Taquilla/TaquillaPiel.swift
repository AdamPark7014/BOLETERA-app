import SwiftUI

// La piel v2 de la taquilla (SISTEMA-V2: una sola marca, dos temas). `RootView` pone `.conPiel(.taquilla)` (la piel ámbar de
// antes) y no se toca; esta capa, dentro de `TaquillaRaizView`, la cambia por Marfil (la omisión desde el rediseño del
// 20-12-2026: la taquilla se usa de día, con el botón principal negro y letra dorada) o por Noche si quien la usa lo eligió.
// Quien ya eligió apariencia a mano la conserva. No cambia sola de noche. Es el mismo camino que la Puerta
// (`PielDePuertaModificador`).

struct PielDeTaquillaModificador: ViewModifier {
    @Environment(\.colorScheme) private var esquemaDelSistema

    func body(content: Content) -> some View {
        let apariencia: Apariencia = Apariencia.compartida
        let modo: ModoApariencia = apariencia.eligio ? apariencia.modo : ModoApariencia.claro
        let oscuro: Bool = modo.resolverOscuro(sistemaOscuro: esquemaDelSistema == .dark)
        let piel: Piel = Pieles.de(.comprador, oscuro: oscuro)
        let esquema: ColorScheme = oscuro ? ColorScheme.dark : ColorScheme.light
        return content
            .environment(\.piel, piel)
            .tint(piel.acento)
            .preferredColorScheme(esquema)
    }
}

extension View {
    /// La piel de la taquilla v2: Marfil por omisión, Noche si se eligió.
    func conPielDeTaquilla() -> some View {
        modifier(PielDeTaquillaModificador())
    }
}

/// Los dos temas de la taquilla, para el renglón «Tema» del Perfil.
enum TaquillaTema {

    /// ¿Se está viendo en Marfil? Sin elegir, Marfil. Con «Automática» elegida a mano, manda el modo del teléfono (no se sabe aquí).
    static var esMarfil: Bool {
        let apariencia: Apariencia = Apariencia.compartida
        return !apariencia.eligio || apariencia.modo == ModoApariencia.claro
    }

    static var nombreActual: String { return esMarfil ? "Marfil" : "Noche" }

    static var opciones: [OpcionHoja] {
        return [
            OpcionHoja(clave: "oscuro", titulo: "Noche", detalle: "Fondo oscuro, para vender de noche", elegida: !esMarfil),
            OpcionHoja(clave: "claro", titulo: "Marfil", detalle: "Fondo claro, como de día", elegida: esMarfil),
        ]
    }

    static func elegir(_ opcion: OpcionHoja) {
        Apariencia.compartida.elegir(opcion.clave == "claro" ? ModoApariencia.claro : ModoApariencia.oscuro)
    }
}
