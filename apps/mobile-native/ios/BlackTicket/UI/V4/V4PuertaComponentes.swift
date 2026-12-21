import SwiftUI
import UIKit

// Piezas del sistema v4 que usa la Puerta (maquetas `20-puerta-escaner` a `23-puerta-otra-puerta`): vidrio sobre la cámara, botón
// redondo de 56 pt, anillo del veredicto (cuenta regresiva del pase) y la palabra grande en Archivo ancho. Ninguna toca la lógica:
// leen los mismos modelos de siempre y conservan los identificadores de accesibilidad de las capturas.

// MARK: Vidrio sobre la cámara

private struct PuertaSobreImagenClave: EnvironmentKey {
    static let defaultValue: Bool = true
}

extension EnvironmentValues {
    /// `true` cuando lo que flota en el Escanear va sobre la imagen de la cámara (vidrio oscuro, letra clara). Sin cámara (error, permiso
    /// negado, simulador) no hay imagen debajo: lo mismo se dibuja con la piel de la pantalla, claro en Marfil y oscuro en Noche, nunca
    /// una píldora oscura sobre fondo claro ni un velo gris encima.
    var puertaSobreImagen: Bool {
        get { self[PuertaSobreImagenClave.self] }
        set { self[PuertaSobreImagenClave.self] = newValue }
    }
}

/// El fondo de lo que flota en el Escanear: vidrio oscuro sobre la cámara o tarjeta de la piel (con su sombra suave) sin ella.
struct V4PuertaSuperficie<Forma: InsettableShape>: View {
    @Environment(\.piel) private var piel
    @Environment(\.puertaSobreImagen) private var sobreImagen
    let forma: Forma
    var radio: CGFloat = V4Radio.lg

    var body: some View {
        if sobreImagen {
            let c: V4Colores = V4Paleta.noche
            forma
                .fill(.ultraThinMaterial)
                .overlay(forma.fill(c.glass))
                .overlay(forma.strokeBorder(c.glassLine, lineWidth: 1))
        } else {
            forma
                .fill(piel.v4.card)
                .v4Sombra(1, radio: radio, piel.v4)
        }
    }
}

private struct V4PuertaVidrioModificador<Forma: InsettableShape>: ViewModifier {
    let forma: Forma

    func body(content: Content) -> some View {
        content.background { V4PuertaSuperficie(forma: forma) }
    }
}

extension View {
    /// Fondo de vidrio oscuro (el de la barra del sistema v4 en Noche) para lo que flota sobre la cámara; sin cámara, tarjeta de la piel.
    func v4PuertaVidrio<Forma: InsettableShape>(_ forma: Forma) -> some View {
        modifier(V4PuertaVidrioModificador(forma: forma))
    }
}

// MARK: Botón redondo

/// El botón redondo de la cámara: 56 pt, vidrio oscuro con el glifo en blanco; activo es champaña con glifo negro. El rótulo solo
/// lo lee VoiceOver (la maqueta no lo escribe).
struct V4PuertaBotonRedondo<Cuerpo: View>: View {
    /// Lo que lee VoiceOver.
    let etiqueta: String
    var activo = false
    var identificador = ""
    var lado: CGFloat = 56
    let accion: () -> Void
    @ViewBuilder var cuerpo: () -> Cuerpo
    @Environment(\.piel) private var piel
    @Environment(\.puertaSobreImagen) private var sobreImagen

    var body: some View {
        let c: V4Colores = sobreImagen ? V4Paleta.noche : piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            cuerpo()
                .foregroundStyle(activo ? c.onInk : c.tx)
                .frame(width: lado, height: lado)
                .background {
                    if activo {
                        Circle().fill(c.ink)
                    } else {
                        V4PuertaSuperficie(forma: Circle(), radio: lado / 2)
                    }
                }
                .contentShape(Circle())
        }
        .buttonStyle(V4EstiloPulsado())
        .frame(minWidth: lado, minHeight: lado)
        .accessibilityLabel(etiqueta)
        .accessibilityIdentifier(identificador)
    }
}

/// El texto de un botón redondo («2×»).
struct V4PuertaTextoRedondo: View {
    let texto: String

    var body: some View {
        Text(texto)
            .font(V4Rol.fuerte.font)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .padding(.horizontal, 4)
    }
}

// MARK: Anillo del veredicto

/// El círculo del veredicto: en un pase es la cuenta regresiva (el trazo da la vuelta al revés mientras faltan segundos para que se cierre
/// solo) con la palomita al centro; en un rechazo es un aro lleno con el glifo. Con «reducir movimiento» el aro se queda entero.
struct V4PuertaAnillo: View {
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    let lado: CGFloat
    /// Color del trazo y del glifo (el de la letra del veredicto).
    let color: Color
    let glifo: String
    var peso: V4Peso = .negrita
    /// Segundos que tarda en vaciarse; `nil` = entero y quieto.
    var segundos: Double? = nil
    /// Aro lleno (rechazos): relleno translúcido y trazo más fino.
    var lleno = false
    @State private var restante: CGFloat = 1

    var body: some View {
        let grosor: CGFloat = lleno ? 4 : max(7, lado * 0.06)
        ZStack {
            if lleno {
                Circle().fill(color.opacity(0.18))
                Circle().strokeBorder(color.opacity(0.94), lineWidth: grosor)
            } else {
                Circle().strokeBorder(color.opacity(0.16), lineWidth: grosor)
                Circle()
                    .trim(from: 0, to: restante)
                    .stroke(color, style: StrokeStyle(lineWidth: grosor, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .padding(grosor / 2)
            }
            V4Glifo(glifo, peso, tam: lado * (lleno ? 0.42 : 0.54))
                .foregroundStyle(color)
        }
        .frame(width: lado, height: lado)
        .onAppear {
            guard let segundos, !sinMovimiento else { return }
            withAnimation(.linear(duration: segundos)) { restante = 0 }
        }
        .accessibilityHidden(true)
    }
}

// MARK: La palabra grande

/// Cuánto mide un renglón de la palabra grande con Archivo ancho a 100 pt (para que ocupe el 88 % del ancho de cualquier pantalla).
enum V4PuertaMedidor {
    static func anchoA100(_ texto: String) -> CGFloat {
        let fuente: UIFont = UIFont(name: V4Fuente.anchoBold, size: 100) ?? UIFont.systemFont(ofSize: 100, weight: .heavy)
        let atributos: [NSAttributedString.Key: Any] = [NSAttributedString.Key.font: fuente]
        let medida: CGSize = (texto as NSString).size(withAttributes: atributos)
        // El rastro del sistema (-0.03 em) aprieta las letras: el renglón mide un poco menos.
        return max(medida.width * 0.97, 1)
    }
}

/// La palabra del veredicto: su tamaño ya viene medido para el ancho de la pantalla y NO crece con la letra del sistema (ya es enorme).
/// Un titular largo va en dos renglones, cada uno en una sola línea.
struct V4PuertaPalabra: View {
    let lineas: [String]
    let puntos: CGFloat
    let color: Color

    var body: some View {
        VStack(spacing: -(puntos * 0.08)) {
            ForEach(lineas.indices, id: \.self) { (i: Int) in
                Text(lineas[i])
                    .font(Font.custom(V4Fuente.anchoBold, fixedSize: puntos))
                    .tracking(-puntos * 0.03)
                    .foregroundStyle(color)
                    .lineLimit(1)
                    .minimumScaleFactor(0.4)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .accessibilityAddTraits(.isHeader)
    }
}

// MARK: Textos del veredicto

/// Las pequeñas cuentas de texto que el diseño pide y el servidor no manda hechas. Todas puras.
enum V4PuertaTextos {
    /// La palabra que se ve: el servidor (y las pruebas) dicen «PUERTA INCORRECTA»; el diseño aprobado dice «PUERTA EQUIVOCADA».
    static func palabraVisible(_ palabra: String) -> String {
        palabra == "PUERTA INCORRECTA" ? "PUERTA EQUIVOCADA" : palabra
    }

    /// «Pasa por Puerta Sur» → «Puerta Sur». `nil` si no es el rechazo de puerta incorrecta o el servidor no dijo cuál es la buena.
    static func puertaCorrecta(titulo: String, detalle: String?) -> String? {
        guard titulo == "PUERTA INCORRECTA", let detalle else { return nil }
        let prefijo: String = "Pasa por "
        guard detalle.hasPrefix(prefijo) else { return nil }
        let resto: String = String(detalle.dropFirst(prefijo.count)).trimmingCharacters(in: .whitespacesAndNewlines)
        return resto.isEmpty ? nil : resto
    }

    /// «Mándalo a la puerta Sur. No se marcó como usado.»: lo que se le dice a quien llegó a la puerta equivocada. Sin puerta buena, solo
    /// el consejo del servidor (o nada).
    static func consejo(puertaBuena: String?, consejo: String?) -> String? {
        let limpio: String? = consejo?.trimmingCharacters(in: .whitespacesAndNewlines).nilSiVacio
        guard let puertaBuena else { return limpio }
        let p: String = puertaBuena.trimmingCharacters(in: .whitespacesAndNewlines)
        let manda: String
        if p.lowercased().hasPrefix("puerta ") {
            manda = "Mándalo a la puerta " + String(p.dropFirst("puerta ".count)) + "."
        } else {
            manda = "Mándalo a " + p + "."
        }
        guard let limpio else { return manda }
        return manda + " " + limpio
    }

    /// «9:37 p. m. · hace 4 min» → «Este boleto ya se usó hace 4 min.». `nil` si el texto no trae el «hace…».
    static func yaSeUso(cuando: String?) -> String? {
        guard let cuando else { return nil }
        let partes: [String] = cuando.components(separatedBy: " · ")
        guard partes.count >= 2, let ultima = partes.last else { return nil }
        let hace: String = ultima.trimmingCharacters(in: .whitespacesAndNewlines)
        guard hace.hasPrefix("hace ") else { return nil }
        return "Este boleto ya se usó " + hace + "."
    }

    /// El glifo Phosphor (y su peso) que sustituye al símbolo del sistema que trae el aspecto del veredicto.
    static func glifo(deIcono icono: String) -> (nombre: String, peso: V4Peso) {
        switch icono {
        case "person.text.rectangle.fill": return ("identification-card", .relleno)
        case "wifi.slash": return ("wifi-slash", .relleno)
        case "exclamationmark.triangle.fill": return ("warning", .relleno)
        case "arrow.triangle.turn.up.right.diamond.fill": return ("door", .regular)
        case "calendar.badge.exclamationmark": return ("calendar-dots", .relleno)
        case "xmark.octagon.fill", "person.fill.xmark": return ("x", .negrita)
        case "checkmark.circle.fill": return ("check", .negrita)
        default: return ("warning", .relleno)
        }
    }
}

private extension String {
    /// `nil` si el texto está vacío.
    var nilSiVacio: String? { isEmpty ? nil : self }
}

/// El título de pantalla de la Puerta (En vivo, Buscar, Escanear, Puerta): la letra ancha del sistema v4, la misma de los veredictos, no la
/// condensada de antes. Alineado a la izquierda con el margen de siempre.
struct V4PuertaTitulo: View {
    @Environment(\.piel) private var piel
    let titulo: String

    var body: some View {
        Text(titulo)
            .font(V4Taq.titulo(32))
            .foregroundStyle(piel.v4.tx)
            .lineLimit(2)
            .minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.s)
            .accessibilityAddTraits(.isHeader)
    }
}
