import SwiftUI

// M-EVENTOS (iOS) · piezas que comparten las cuatro hojas de riesgo (publicar, armar el arte, duplicar y cancelar): una caja con
// borde fino, una fila de dato, la barra de avance, una lista con viñetas y los estados de carga y de fallo. Solo colores y
// tamaños del sistema de diseño (`piel.bt`, `BtLetra`, `Esp`); los textos y las reglas viven en `AdminEvRiesgoReglas`.

// MARK: Caja

/// Agrupa lo que va junto: superficie 1, borde fino y 16 pt de aire. Sin altura fija: crece con la letra grande.
struct AdminEvRiesgoCaja<Contenido: View>: View {
    @Environment(\.piel) private var piel
    var espacio: CGFloat = Esp.s
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: espacio) {
            contenido()
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }
}

/// La línea fina que separa filas dentro de una caja.
struct AdminEvRiesgoLinea: View {
    @Environment(\.piel) private var piel

    var body: some View {
        Rectangle()
            .fill(piel.bt.hairline)
            .frame(height: 1)
            .accessibilityHidden(true)
    }
}

// MARK: Fila de dato

/// «Dinero que se devuelve ······ $1,200.00». La etiqueta se parte en renglones si hace falta; el valor no.
struct AdminEvRiesgoFila: View {
    @Environment(\.piel) private var piel
    let etiqueta: String
    let valor: String
    var fuerte = false

    var body: some View {
        let colores: BtColores = piel.bt
        let rol: BtRolLetra = fuerte ? BtLetra.bodyStrong : BtLetra.body
        let colorDeLaEtiqueta: Color = fuerte ? colores.text1 : colores.text2
        HStack(alignment: .firstTextBaseline, spacing: Esp.m) {
            Text(etiqueta)
                .btRol(rol)
                .foregroundStyle(colorDeLaEtiqueta)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(valor)
                .btRol(rol)
                .foregroundStyle(colores.text1)
                .multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Barra de avance

/// Cuánto de la lista está en orden. Decorativa: el texto de al lado dice lo mismo para VoiceOver.
struct AdminEvRiesgoBarra: View {
    @Environment(\.piel) private var piel
    let parte: Double
    let color: Color

    var body: some View {
        let colores: BtColores = piel.bt
        let tramo: Double = min(max(parte, 0), 1)
        GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .leading) {
                Capsule().fill(colores.surface4)
                Capsule()
                    .fill(color)
                    .frame(width: geo.size.width * CGFloat(tramo))
            }
        }
        .frame(height: 8)
        .accessibilityHidden(true)
    }
}

// MARK: Lista con viñetas

/// «• Falta el mapa» por renglón. Para lo que bloquea una publicación y las órdenes que no se pudieron devolver.
struct AdminEvRiesgoLista: View {
    @Environment(\.piel) private var piel
    let items: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.mini) {
            ForEach(Array(items.enumerated()), id: \.offset) { (entrada: (offset: Int, element: String)) in
                Text("• \(entrada.element)")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.bt.text2)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

// MARK: Estados

/// Mientras llega algo: el girador y lo que se está haciendo.
struct AdminEvRiesgoCargando: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        VStack(spacing: Esp.m) {
            ProgressView()
                .controlSize(.large)
                .tint(piel.bt.gold)
            Text(texto)
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.text2)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, minHeight: 160)
        .accessibilityElement(children: .combine)
    }
}

/// Cuando la hoja no pudo ni abrir: dice qué pasó con palabras de persona. «Reintentar» solo donde reintentar puede servir (no con
/// un 403 ni con la sesión vencida).
struct AdminEvRiesgoFalloVista: View {
    @Environment(\.piel) private var piel
    let fallo: AdminEvRiesgoFallo
    var reintentar: (() -> Void)? = nil

    private var icono: String {
        switch fallo.clase {
        case .sinSenal: return "ph_wifi_slash"
        case .sinPermiso: return "ph_lock"
        case .sesionVencida: return "ph_lock"
        case .general: return "ph_warning"
        }
    }

    private var color: Color {
        let colores: BtColores = piel.bt
        switch fallo.clase {
        case .sinSenal: return colores.warn
        case .sinPermiso: return colores.warn
        case .sesionVencida: return colores.warn
        case .general: return colores.danger
        }
    }

    private var sePuedeReintentar: Bool {
        switch fallo.clase {
        case .sinPermiso: return false
        case .sesionVencida: return false
        case .sinSenal: return reintentar != nil
        case .general: return reintentar != nil
        }
    }

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(spacing: Esp.m) {
            IconoBT(icono, tam: BtTamano.iconoVacio)
                .foregroundStyle(color)
            Text(fallo.titulo)
                .btRol(BtLetra.headline)
                .foregroundStyle(colores.text1)
                .multilineTextAlignment(.center)
            Text(fallo.mensaje)
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if sePuedeReintentar, let reintentar {
                BotonBT(titulo: "Reintentar", estilo: .secundario, icono: "ph_arrow_clockwise") {
                    reintentar()
                }
            }
        }
        .padding(.vertical, Esp.l)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
    }
}
