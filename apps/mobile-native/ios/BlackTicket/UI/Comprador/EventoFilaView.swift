import SwiftUI

/// Estado de la fila virtual en la ficha: entrando, esperando turno, error o «ya es tu turno».
/// Port de Android: `WaitingRoomScreen.kt`.
@MainActor
struct EventoFilaView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    let modelo: EventoModelo

    var body: some View {
        switch modelo.fila {
        case .libre:
            if modelo.conFila {
                BannerAviso(
                    texto: "Es tu turno. Ya puedes apartar. Tu pase está ligado a esta sesión.",
                    tipo: .exito
                )
            }
        case .entrando:
            HStack(spacing: 12) {
                ProgressView().tint(piel.acento)
                Text("Entrando a la fila…")
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tinta)
            }
            .tarjeta(piel)
            .accessibilityElement(children: .combine)
        case .enFila(let situacion):
            EventoFilaTarjeta(situacion: situacion, aviso: modelo.avisoFila)
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                Task { await modelo.cargar(api: sesion.comprador) }
            })
            .tarjeta(piel)
        }
    }
}

/// La tarjeta de «estás en la fila»: lugar, gente delante, espera estimada y el aviso de PROFECO.
struct EventoFilaTarjeta: View {
    @Environment(\.piel) private var piel
    let situacion: EstadoFila
    let aviso: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                IconoCuadro(sistema: "person.3.fill", color: ColorModulo.morado, lado: 42)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Estás en la fila")
                        .font(Tipografia.texto(18, .bold))
                        .foregroundStyle(piel.tinta)
                    Text("Esta pantalla se actualiza sola. Cuando sea tu turno podrás apartar.")
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
            Text(CompraFila.textoPosicion(situacion))
                .font(Tipografia.cifra(30))
                .foregroundStyle(Marca.doradoSuave)
                .accessibilityAddTraits(.updatesFrequently)
            if situacion.ahead > 0 {
                CarteleraDato(icono: "person.2.fill", color: ColorModulo.azul, texto: "Delante: \(Formato.entero(situacion.ahead))")
            }
            if let espera = CompraFila.textoEspera(situacion) {
                CarteleraDato(icono: "hourglass", color: ColorModulo.ambar, texto: espera)
            }
            if let abre = CompraFila.textoApertura(situacion.opensAt) {
                CarteleraDato(icono: "clock.fill", color: ColorModulo.turquesa, texto: abre)
            }
            if let aviso {
                BannerAviso(texto: aviso, tipo: .aviso)
            }
            Text("El orden se sortea al abrir; no depende de quién llegó primero.")
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
            Text("Entrar a la fila no garantiza boleto: el cupo se agota y llegar a tu turno no asegura que queden lugares.")
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
        }
        .tarjeta(piel)
    }
}
