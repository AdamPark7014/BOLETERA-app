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
                V4Boton(titulo: "Reintentar", glifo: "arrow-clockwise", estilo: .secundario, accion: reintentar)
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

/// Un estado vacío: ícono, título y una frase. Con la pantalla baja (teléfono acostado) el ícono va junto al título y el aire es
/// menor, para que se lea entero bajo el campo de búsqueda (PU7-06); con letra enorme la letra se acota al tope de las barras
/// (1.35×) para que el estado quepa sobre la barra de pestañas en vez de quedar tapado por ella.
@MainActor
struct EstadoVacioPuertaView: View {
    @Environment(\.piel) private var piel
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let icono: String
    let titulo: String
    var detalle: String? = nil
    var color: Color = ColoresPuerta.buscar
    /// Clave del ícono 3D; sin ella, el símbolo del sistema.
    var modulo: String? = nil

    private var alturaBaja: Bool { claseVertical == .compact }

    private var enFila: Bool {
        EstadoVacioPuertaR9.enFila(alturaBaja: alturaBaja, escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra))
    }

    @ViewBuilder private func simbolo(_ puntos: CGFloat) -> some View {
        if let modulo {
            V4IconoModulo(modulo, lado: puntos * 1.8)
        } else {
            Image(systemName: icono)
                .font(.system(size: puntos, weight: .semibold))
                .foregroundStyle(color)
                .accessibilityHidden(true)
        }
    }

    private var tituloDelEstado: some View {
        Text(titulo)
            .font(Tipo.subtitulo)
            .foregroundStyle(piel.tinta)
            .multilineTextAlignment(.center)
    }

    var body: some View {
        VStack(spacing: alturaBaja ? 8 : 12) {
            if enFila {
                HStack(spacing: 12) {
                    simbolo(32)
                    tituloDelEstado
                }
            } else {
                simbolo(40)
                tituloDelEstado
            }
            if let detalle {
                Text(detalle)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            }
        }
        .padding(.horizontal, 28)
        .padding(.vertical, EstadoVacioPuertaR9.relleno(alturaBaja: alturaBaja))
        .frame(maxWidth: .infinity)
        .letraAcotada()
        .accessibilityElement(children: .combine)
    }
}
