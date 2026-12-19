import SwiftUI

/// Colores de acento que solo usa la interfaz Promotor, los mismos de Android (`ui/promotor/*`).
/// Todo lo demás sale de `piel` y `ColorModulo`.
enum PromotorColores {
    /// Anillo de ventas sobre la tarjeta verde oscuro.
    static let verdeClaro = Color(hex: 0x6FE0A8)
    // PR4-07 (ronda 7): el promotor es un solo sistema verde. El arco de Entradas y sus cifras ya no son azules: el arco usa
    // `verdeClaro` sobre la tarjeta oscura y las cifras sobre fondo claro usan `piel.acento` (verde 1E7A55, 5,4:1 sobre blanco).
}

/// Lo que mide la zona de contenido de Ventas y Entradas (sin el riel): con eso se decide si van en dos columnas.
struct PromotorAnchoClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        let siguiente: CGFloat = nextValue()
        if siguiente > 0 { value = siguiente }
    }
}

/// Anillo de avance con algo en el centro. La fracción va de 0 a 1.
struct PromotorAnillo<Centro: View>: View {
    let fraccion: Double
    let color: Color
    let pista: Color
    var grosor: CGFloat = 12
    @ViewBuilder var centro: () -> Centro

    private var fraccionSegura: CGFloat {
        CGFloat(min(1, max(0, fraccion)))
    }

    var body: some View {
        ZStack {
            Circle()
                .stroke(pista, lineWidth: grosor)
            Circle()
                .trim(from: 0, to: fraccionSegura)
                .stroke(color, style: StrokeStyle(lineWidth: grosor, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(.easeOut(duration: 0.6), value: fraccionSegura)
            centro()
        }
        .padding(grosor / 2)
    }
}

/// Barra horizontal de avance. El texto que la acompaña dice la cifra: la barra sola no se lee con VoiceOver.
struct PromotorBarra: View {
    @Environment(\.piel) private var piel
    let fraccion: Double
    var color: Color
    var alto: CGFloat = 8
    /// Color del riel. Sin él, el borde de la piel (sirve sobre tarjetas claras).
    var pista: Color? = nil
    /// Un filo más oscuro alrededor de lo lleno: con colores claros (los del mapa) la barra se ve contra la tarjeta (PR6-06).
    var contorno: Color? = nil

    private var fraccionSegura: CGFloat {
        CGFloat(min(1, max(0, fraccion)))
    }

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(pista ?? piel.borde)
                Capsule()
                    .fill(color)
                    .frame(width: geo.size.width * fraccionSegura)
                    .overlay {
                        if let contorno, fraccionSegura > 0.02 {
                            Capsule().strokeBorder(contorno, lineWidth: 1)
                        }
                    }
            }
        }
        .frame(height: alto)
        .accessibilityHidden(true)
    }
}

/// Línea fina entre renglones de una tarjeta.
struct PromotorSeparador: View {
    @Environment(\.piel) private var piel

    var body: some View {
        Rectangle()
            .fill(piel.borde)
            .frame(height: 1)
            .accessibilityHidden(true)
    }
}

/// Título de sección sobre las tarjetas («Por zona»).
struct PromotorTituloSeccion: View {
    @Environment(\.piel) private var piel
    let texto: String

    init(_ texto: String) {
        self.texto = texto
    }

    var body: some View {
        Text(texto)
            .font(Tipografia.texto(18, .bold))
            .foregroundStyle(piel.tinta)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 4)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Tarjeta con un dato grande: «Última hora  +35».
struct PromotorDato: View {
    @Environment(\.piel) private var piel
    let etiqueta: String
    let valor: String
    let color: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(etiqueta)
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.tintaSuave)
            Text(valor)
                .font(Tipografia.cifra(34, .bold))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .tarjeta(piel)
        .accessibilityElement(children: .combine)
    }
}

/// «Actualizado hace 12 s», con girador mientras se pide y un botón opcional para actualizar a mano.
struct PromotorActualizado: View {
    @Environment(\.piel) private var piel
    let actualizado: Date?
    let refrescando: Bool
    var alActualizar: (() -> Void)? = nil

    var body: some View {
        let ultima = actualizado
        HStack(spacing: 8) {
            if refrescando {
                ProgressView()
                    .controlSize(.small)
                    .tint(piel.acento)
            } else {
                Image(systemName: "clock.arrow.circlepath")
                    .foregroundStyle(piel.acento)
                    .accessibilityHidden(true)
            }
            TimelineView(.periodic(from: Date(), by: 1)) { contexto in
                Text(PromotorTiempo.haceTexto(desde: ultima, ahora: contexto.date))
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
            }
            Spacer(minLength: 0)
            if let alActualizar {
                BotonTexto(titulo: "Actualizar", accion: alActualizar)
            }
        }
        .frame(minHeight: 44)
    }
}

/// Si el refresco falló pero ya hay datos a la vista, se dejan y se avisa (no se borra la pantalla).
struct PromotorAvisoRefresco: View {
    let resumen: PromotorResumenModelo

    var body: some View {
        if let aviso = resumen.aviso, resumen.estado.valor != nil {
            BannerAviso(texto: "No se pudo actualizar. \(aviso) Se muestran los últimos datos que llegaron.", tipo: .aviso)
        }
    }
}
