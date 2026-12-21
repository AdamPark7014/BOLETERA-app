import SwiftUI
import UIKit
import Observation

// La barra de pestañas de abajo y todo lo que vive pegado al borde inferior (ronda 3 del capataz, causa raíz número uno).
//
// Qué fallaba: la barra se ponía con `safeAreaInset` sobre un `NavigationStack`, y el área segura de la barra NO llegaba
// a la barra de acción («Cobrar», «Cerrar caja», Entrada/Salida, «Comprar») ni a las listas de adentro: se dibujaban
// debajo de la barra de pestañas. Ahora la barra ocupa su propio renglón (un `VStack`): el contenido termina arriba de
// ella, así que su borde inferior, su margen inferior y cada `safeAreaInset(edge: .bottom)` de adentro ya cuentan con
// la barra sin que cada pantalla mida nada. La barra es OPACA (nunca deja ver el contenido a través), se esconde sola
// con el teclado abierto y una pantalla de detalle puede pedir que se esconda (`ocultaBarraInferior()`).

/// Reglas puras de la barra inferior. Se prueban sin pantalla (`BarraInferiorTests`).
enum ReglasBarraInferior {
    /// Un teclado «cuenta» desde esta altura: el atajo flotante de un iPad con teclado físico no esconde la barra.
    static let tecladoMinimo: CGFloat = 100

    /// La barra se ve solo con la navegación de abajo (no riel), sin teclado y sin una pantalla que la pida oculta.
    static func visible(conRiel: Bool, tecladoVisible: Bool, ocultaPorPantalla: Bool) -> Bool {
        !conRiel && !tecladoVisible && !ocultaPorPantalla
    }

    /// ¿Este teclado de `altoTeclado` pt es uno que tapa la pantalla?
    static func tecladoCubre(altoTeclado: CGFloat) -> Bool {
        altoTeclado >= tecladoMinimo
    }

    /// Alto que le queda al contenido: la ventana menos la barra, si la barra se ve.
    static func altoDeContenido(ventana: CGFloat, barra: CGFloat, barraVisible: Bool) -> CGFloat {
        max(0, barraVisible ? ventana - barra : ventana)
    }

    /// ¿Una barra de acción que termina en `finDeAccion` queda por encima de la barra de pestañas que empieza en `inicioDeBarra`?
    static func quedaSobreLaBarra(finDeAccion: CGFloat, inicioDeBarra: CGFloat) -> Bool {
        finDeAccion <= inicioDeBarra
    }
}

/// Quién pide esconder la barra de pestañas. Cada pantalla de detalle se anota con un identificador propio al aparecer y
/// se borra al desaparecer: con dos pantallas apiladas la barra vuelve cuando se van las dos.
@Observable
final class BarraInferiorEstado {
    var ocultaPor: Set<String> = []

    var oculta: Bool { !ocultaPor.isEmpty }

    func pedirOcultar(_ id: String) { ocultaPor.insert(id) }

    func soltar(_ id: String) { ocultaPor.remove(id) }
}

private struct BarraInferiorClave: EnvironmentKey {
    static let defaultValue: BarraInferiorEstado = BarraInferiorEstado()
}

extension EnvironmentValues {
    /// El estado de la barra de pestañas del marco donde vive la pantalla (uno de reposo si no hay marco).
    var barraInferior: BarraInferiorEstado {
        get { self[BarraInferiorClave.self] }
        set { self[BarraInferiorClave.self] = newValue }
    }
}

private struct OcultaBarraInferior: ViewModifier {
    @Environment(\.barraInferior) private var estado
    @State private var id: String = UUID().uuidString

    func body(content: Content) -> some View {
        content
            .onAppear { estado.pedirOcultar(id) }
            .onDisappear { estado.soltar(id) }
    }
}

private struct SiguiendoTeclado: ViewModifier {
    @Binding var visible: Bool

    func body(content: Content) -> some View {
        content
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { (nota: Notification) in
                let marco: CGRect = (nota.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect) ?? .zero
                visible = ReglasBarraInferior.tecladoCubre(altoTeclado: marco.height)
            }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { (_: Notification) in
                visible = false
            }
    }
}

extension View {
    /// Esta pantalla (el detalle de un evento, por ejemplo) se ve a pantalla completa: la barra de pestañas se esconde
    /// mientras esté en pantalla.
    func ocultaBarraInferior() -> some View {
        modifier(OcultaBarraInferior())
    }

    /// Pone en `visible` si el teclado está abierto.
    func siguiendoTeclado(_ visible: Binding<Bool>) -> some View {
        modifier(SiguiendoTeclado(visible: visible))
    }
}

/// El contenido arriba y la barra de abajo en su propio renglón. Si hay riel (o teclado, o una pantalla pidió esconderla)
/// la barra no se dibuja y el contenido ocupa todo. Lo usan `MarcoConBarra` (Promotor, Taquilla, Puerta), el admin y el comprador.
struct ContenidoConBarraInferior<Contenido: View, Barra: View>: View {
    let conRiel: Bool
    @ViewBuilder var barra: () -> Barra
    @ViewBuilder var contenido: () -> Contenido

    @State private var estado = BarraInferiorEstado()
    @State private var teclado = false

    var body: some View {
        let visible: Bool = ReglasBarraInferior.visible(
            conRiel: conRiel, tecladoVisible: teclado, ocultaPorPantalla: estado.oculta)
        VStack(spacing: 0) {
            contenido()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            if visible {
                barra()
            }
        }
        .environment(\.barraInferior, estado)
        .siguiendoTeclado($teclado)
    }
}

// MARK: Área segura de arriba

/// Lo que mide la barra de estado (con la isla o la muesca) en la ventana de la app.
enum AreaSegura {
    @MainActor
    static var arriba: CGFloat {
        let escenas: [UIWindowScene] = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let ventana: UIWindow? = escenas.flatMap { $0.windows }.first(where: { $0.isKeyWindow })
        return ventana?.safeAreaInsets.top ?? 0
    }
}

private struct ScrimBarraEstado: ViewModifier {
    @Environment(\.piel) private var piel
    /// `false` lo deja en la vista pero transparente (Inicio lo apaga mientras el cartel del héroe sube hasta el borde).
    var visible = true

    func body(content: Content) -> some View {
        content.overlay(alignment: .top) {
            let arriba: CGFloat = MainActor.assumeIsolated { AreaSegura.arriba }
            if arriba > 0 {
                VStack(spacing: 0) {
                    piel.fondo.frame(height: arriba)
                    LinearGradient(
                        colors: [piel.fondo, piel.fondo.opacity(0)], startPoint: .top, endPoint: .bottom
                    )
                    .frame(height: 10)
                }
                .opacity(visible ? 1 : 0)
                .animation(.easeOut(duration: 0.15), value: visible)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
                .ignoresSafeArea(edges: .top)
            }
        }
    }
}

extension View {
    /// Fondo de la piel bajo la barra de estado: lo que se desplaza no choca con el reloj ni con las señales.
    /// `visible: false` lo hace transparente sin cambiar la vista (quitarlo con un `if` reconstruía la pantalla y su desplazamiento).
    func scrimBarraEstado(visible: Bool = true) -> some View {
        modifier(ScrimBarraEstado(visible: visible))
    }
}

// MARK: Etiqueta y valor que no se parten

/// Una etiqueta y su valor: en un renglón con letra normal; apilados (etiqueta arriba, valor abajo) con letra grande, para
/// que ninguna palabra se parta a media palabra ni el valor se corte.
struct EtiquetaValorBT<Etiqueta: View, Valor: View>: View {
    @Environment(\.dynamicTypeSize) private var tamano
    var espacio: CGFloat = Esp.s
    @ViewBuilder var etiqueta: () -> Etiqueta
    @ViewBuilder var valor: () -> Valor

    var body: some View {
        if Adaptable.esLetraGrande(tamano) {
            VStack(alignment: .leading, spacing: Esp.mini) {
                etiqueta()
                valor()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            HStack(alignment: .firstTextBaseline, spacing: espacio) {
                etiqueta()
                Spacer(minLength: espacio)
                valor()
            }
        }
    }
}

// MARK: Rojo legible

/// Mezcla `base` con blanco, en pasos de 4 %, hasta que contraste al menos `minimo` contra `fondo` (WCAG). Si ya contrasta,
/// devuelve `base`. Con fondo claro el contraste se busca mezclando con negro. Todo en `0xRRGGBB`.
func colorLegible(base: UInt32, sobre fondo: UInt32, minimo: Double = 4.5) -> UInt32 {
    if contrasteWcag(base, fondo) >= minimo { return base }
    let aclarar: Bool = luminanciaRelativa(fondo) < 0.5
    let destino: UInt32 = aclarar ? 0xFFFFFF : 0x000000
    var mejor: UInt32 = base
    var paso = 1
    while paso <= 25 {
        let t: Double = Double(paso) * 0.04
        let r: UInt32 = mezclaCanal((base >> 16) & 0xFF, (destino >> 16) & 0xFF, t)
        let g: UInt32 = mezclaCanal((base >> 8) & 0xFF, (destino >> 8) & 0xFF, t)
        let b: UInt32 = mezclaCanal(base & 0xFF, destino & 0xFF, t)
        mejor = (r << 16) | (g << 8) | b
        if contrasteWcag(mejor, fondo) >= minimo { return mejor }
        paso += 1
    }
    return mejor
}

private func mezclaCanal(_ a: UInt32, _ b: UInt32, _ t: Double) -> UInt32 {
    let valor: Double = Double(a) + (Double(b) - Double(a)) * t
    return UInt32(min(max(valor.rounded(), 0), 255))
}

extension Piel {
    /// El rojo de «peligro» como TEXTO o ícono sobre las tarjetas de esta piel: el mismo rojo, aclarado lo justo para
    /// llegar a 4.5:1 contra `superficie` (el de la puerta, #B91C1C, daba 2.65:1 sobre sus tarjetas).
    var peligroTexto: Color {
        Color(hex: colorLegible(base: hex.peligro, sobre: hex.superficie))
    }
}
