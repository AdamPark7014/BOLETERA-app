import SwiftUI

/// La hoja de un aviso de una sola vez («Tu cuenta ahora entra con Google»), con su botón «Entendido».
/// La abre `RootView` cuando `SessionStore.avisoUnico` trae algo y lo borra al cerrarse.
struct AvisoUnicoHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let aviso: AvisoUnico

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.m) {
                Text(aviso.titulo)
                    .font(Tipo.subtitulo).foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(aviso.texto)
                    .font(Tipo.cuerpo).foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                BotonBT(titulo: "Entendido") { cerrar() }
                    .padding(.top, Esp.s)
            }
        }
    }
}
