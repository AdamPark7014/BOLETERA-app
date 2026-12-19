import SwiftUI

// Estados de las cuatro pantallas de la puerta (cargando, error, vacío) con letra de quiosco: nada baja de 16 pt (las vistas
// comunes `EstadoCargandoView`, `EstadoVacioView` y `EstadoErrorView` usan 15 pt y no se pueden cambiar desde aquí).
//
// Cómo se llega a cada estado de la puerta (ver el informe de la ronda 8):
//   - Cargando: abrir En vivo o Buscar con la red lenta («Cargando el conteo…», «Buscando…»).
//   - Error del servidor: el API contesta 5xx → «No se pudo cargar» + «Reintentar».
//   - Sin señal: modo avión o red caída → «Sin señal» + «Reintentar» (en Escanear, además, la banda y el chip de señal).
//   - Vacío: Buscar sin texto («Busca un boleto»), sin resultados («No encontramos boletos»), historial sin escaneos.
//   - Sesión vencida: el API contesta 401 → el escaneo muestra el veredicto «SESIÓN VENCIDA / ENTRA DE NUEVO» y el resto de las
//     pantallas el mensaje del API con «Reintentar».

/// «Cargando…» con girador y texto de 16 pt.
@MainActor
struct EstadoCargandoPuertaView: View {
    @Environment(\.piel) private var piel
    var texto = "Cargando…"

    var body: some View {
        VStack(spacing: 12) {
            ProgressView().controlSize(.large).tint(piel.acento)
            Text(texto)
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, minHeight: 200)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("puerta.estado.cargando")
    }
}

/// «Sin señal» o «No se pudo cargar», con el mensaje del servidor y «Reintentar».
@MainActor
struct EstadoErrorPuertaView: View {
    @Environment(\.piel) private var piel
    let mensaje: String
    var sinSenal = false
    var reintentar: (() -> Void)? = nil

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill")
                .font(.system(size: 38, weight: .semibold))
                .foregroundStyle(sinSenal ? ColoresPuerta.marcoAviso : ColoresPuerta.marcoRechazo)
                .accessibilityHidden(true)
            Text(sinSenal ? "Sin señal" : "No se pudo cargar")
                .font(Tipo.subtitulo)
                .foregroundStyle(piel.tinta)
            Text(mensaje)
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
            if let reintentar {
                BotonBT(titulo: "Reintentar", estilo: .secundario, icono: "arrow.clockwise", accion: reintentar)
                    .frame(maxWidth: 280)
            }
        }
        .padding(.horizontal, 28)
        .padding(.vertical, 28)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(sinSenal ? "puerta.estado.sinSenal" : "puerta.estado.error")
    }
}

/// Un estado vacío: ícono, título y una frase.
@MainActor
struct EstadoVacioPuertaView: View {
    @Environment(\.piel) private var piel
    let icono: String
    let titulo: String
    var detalle: String? = nil
    var color: Color = ColoresPuerta.buscar

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: icono)
                .font(.system(size: 40, weight: .semibold))
                .foregroundStyle(color)
                .accessibilityHidden(true)
            Text(titulo)
                .font(Tipo.subtitulo)
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
            if let detalle {
                Text(detalle)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            }
        }
        .padding(.horizontal, 28)
        .padding(.vertical, 24)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }
}
