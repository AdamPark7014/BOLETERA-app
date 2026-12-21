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

/// Un dato grande, plano (filete arriba, sin caja): «Última hora  +35». Rediseño 20-12-2026: las dos cifras de cada fila miden lo mismo.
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
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .top) {
            Rectangle().fill(piel.borde).frame(height: 1)
        }
        .accessibilityElement(children: .combine)
    }
}

/// «Actualizado hace 12 s», con girador mientras se pide y un botón opcional para actualizar a mano.
/// PR7-01: con letra grande el texto y «Actualizar» van uno sobre otro (antes compartían renglón y «Actualizado» se partía a
/// media palabra); con letra normal van en fila si caben y, si no, también apilados. El texto nunca se parte dentro de una palabra.
struct PromotorActualizado: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let actualizado: Date?
    let refrescando: Bool
    var alActualizar: (() -> Void)? = nil

    var body: some View {
        let ultima: Date? = actualizado
        let apilar: Bool = PromotorLetraGrande.actualizadoApilado(
            letraGrande: Adaptable.esLetraGrande(tamanoLetra), conBoton: alActualizar != nil)
        Group {
            if apilar {
                apilado(ultima)
            } else {
                ViewThatFits(in: .horizontal) {
                    enFila(ultima)
                    apilado(ultima)
                }
            }
        }
        .frame(minHeight: 44)
    }

    /// El ícono (o el girador) y el texto, juntos. `enUnaLinea` lo mide a su ancho natural para que `ViewThatFits` descarte
    /// la fila cuando no cabe, en vez de comprimir el texto.
    private func mensaje(_ ultima: Date?, enUnaLinea: Bool) -> some View {
        let lineas: Int? = enUnaLinea ? 1 : nil
        return HStack(alignment: enUnaLinea ? VerticalAlignment.center : VerticalAlignment.top, spacing: 8) {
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
                    .lineLimit(lineas)
                    .fixedSize(horizontal: enUnaLinea, vertical: true)
            }
        }
    }

    private func enFila(_ ultima: Date?) -> some View {
        HStack(spacing: 8) {
            mensaje(ultima, enUnaLinea: true)
            Spacer(minLength: 0)
            if let alActualizar {
                BotonTexto(titulo: "Actualizar", accion: alActualizar)
            }
        }
    }

    private func apilado(_ ultima: Date?) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            mensaje(ultima, enUnaLinea: false)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let alActualizar {
                BotonTexto(titulo: "Actualizar", accion: alActualizar)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

/// Texto de un botón largo del Promotor («Compartir resumen», «Descargar ventas»): hasta dos renglones centrados, el ícono
/// centrado en vertical junto al bloque de texto y aire arriba y abajo (PR7-03). Es solo la cara del botón: la usan un
/// `ShareLink` y un `Button`.
struct PromotorEtiquetaBoton: View {
    @Environment(\.piel) private var piel
    let texto: String
    let icono: String
    /// Relleno de acento (botón principal) o solo contorno (secundario).
    var lleno = true
    var cargando = false

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            if cargando {
                ProgressView().tint(lleno ? piel.sobreAcento : piel.acento)
            } else {
                Image(systemName: icono)
                    .font(Tipografia.texto(16, .semibold))
                    .accessibilityHidden(true)
            }
            Text(texto)
                .font(Tipografia.texto(16, .bold))
                .lineLimit(PromotorLetraGrande.lineasBotonLargo)
                .minimumScaleFactor(0.8)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(lleno ? piel.sobreAcento : piel.tinta)
        .padding(.horizontal, Esp.m)
        .padding(.vertical, PromotorLetraGrande.rellenoVerticalBotonLargo)
        .frame(maxWidth: .infinity, minHeight: PromotorLetraGrande.altoMinimoBotonLargo)
        .background(
            lleno ? piel.acento : Color.clear,
            in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Radio.boton, style: .continuous)
                .stroke(lleno ? Color.clear : piel.bordeControl, lineWidth: 1.5))
        .contentShape(RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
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
