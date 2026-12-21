import SwiftUI

// Piezas de vista de la ronda 8 de ENTRAR y CREAR CUENTA (AUTH-R6-01, AUTH-R6-02, AUTH-R6-03). Las reglas que usan están en
// `Data/AuthRonda8.swift` y se prueban en `AuthRonda8Tests`.

/// AUTH-R6-01: los puntos de la contraseña, dibujados por SwiftUI. El campo seguro del sistema (`SecureField`) sigue siendo
/// el que recibe lo que se teclea (autorrelleno, teclado seguro, cursor), pero con el texto transparente; encima va este
/// renglón con un «•» por carácter, con la misma letra y el color de la tinta de la piel. Así los puntos se ven aunque el
/// sistema los pinte negros sobre el campo oscuro, o no los incluya en una captura.
struct PuntosDeClave: View {
    @Environment(\.piel) private var piel
    let cantidad: Int

    var body: some View {
        Text(AuthRonda8.puntosClave(cantidad: cantidad))
            .font(V4Rol.cuerpo.font)
            .foregroundStyle(piel.v4.tx)
            .lineLimit(1)
            .truncationMode(.head)
            .frame(maxWidth: .infinity, alignment: .leading)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// AUTH-R6-02: el error de un campo o de una casilla. El ícono crece con la letra pero con tope (`ladoIconoError`): con el
/// `Label` de antes el «!» se hacía gigante con la letra grande. El renglón se lee como un solo elemento: «Error: …».
struct ErrorDeCampo: View {
    @Environment(\.piel) private var piel
    @ScaledMetric(relativeTo: .caption) private var ladoBase: CGFloat = AuthRonda8.ladoIconoErrorBase

    let texto: String
    /// Cuánto se mete desde la izquierda (la casilla alinea el error con su texto, no con el cuadro).
    var sangria: CGFloat = 0

    var body: some View {
        let lado: CGFloat = AuthRonda8.ladoIconoError(escalado: ladoBase)
        HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
            Image(systemName: "exclamationmark.circle.fill")
                .font(.system(size: lado, weight: .semibold))
                .accessibilityHidden(true)
            Text(texto)
                .font(V4Rol.etiqueta.font)
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(piel.v4.bad)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, sangria)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Error: \(texto)")
    }
}

/// AUTH-R6-03: franja que se desvanece hacia el fondo, sobre el pie fijo del botón. Lo que queda tras el pie se lee como
/// contenido que sigue (se desplaza), no como un renglón cortado por una barra.
struct DesvanecidoPie: View {
    @Environment(\.piel) private var piel

    var body: some View {
        LinearGradient(
            colors: [piel.v4.bg.opacity(0), piel.v4.bg],
            startPoint: .top,
            endPoint: .bottom
        )
        .frame(height: AuthRonda8.altoDesvanecido)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
