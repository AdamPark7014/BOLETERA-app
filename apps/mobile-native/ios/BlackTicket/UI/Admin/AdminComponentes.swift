import SwiftUI

// Piezas compartidas por las cuatro pestañas del admin. Todo lee los colores de la piel
// (`@Environment(\.piel)`): la interfaz ya viene con `.conPiel(.admin)` desde fuera.

// MARK: Colores por tono

extension AdminTono {
    /// El color de la piel para este tono. Lo neutro va en la tinta suave.
    func color(_ piel: Piel) -> Color {
        switch self {
        case .exito: return piel.exito
        case .aviso: return piel.aviso
        case .peligro: return piel.peligro
        case .neutro: return piel.tintaSuave
        }
    }

    /// Color de módulo para los cuadros de ícono (nunca gris).
    var colorModulo: Color {
        switch self {
        case .exito: return ColorModulo.verde
        case .aviso: return ColorModulo.ambar
        case .peligro: return ColorModulo.coral
        case .neutro: return ColorModulo.azul
        }
    }
}

// MARK: Carga con los cuatro estados

/// Pinta una pantalla según su estado: cargando, error (con «Sin señal» aparte), sin permiso o contenido.
/// Si ya había datos y el refresco falló, los datos se quedan y arriba sale un aviso.
struct AdminCargaView<Valor, Contenido: View>: View {
    let pantalla: AdminPantallaEstado<Valor>
    var textoCargando = "Cargando…"
    var detalleSinPermiso = "Tu rol no puede ver esta información. Si la necesitas, pídesela a un administrador."
    var reintentar: (() -> Void)? = nil
    @ViewBuilder var contenido: (Valor) -> Contenido

    var body: some View {
        if pantalla.sinPermiso {
            AdminSinPermisoView(detalle: detalleSinPermiso)
        } else {
            cuerpo
        }
    }

    @ViewBuilder private var cuerpo: some View {
        switch pantalla.estado {
        case .inicial, .cargando:
            EstadoCargandoView(texto: textoCargando)
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: reintentar)
        case .listo(let valor):
            VStack(alignment: .leading, spacing: 12) {
                if let aviso = pantalla.aviso {
                    BannerAviso(texto: "No se pudo actualizar. \(aviso)", tipo: .aviso)
                }
                contenido(valor)
            }
        }
    }
}

/// El rol no puede ver esta pantalla (403): se explica en palabras, sin código de error.
struct AdminSinPermisoView: View {
    var detalle = "Tu rol no puede ver esta información. Si la necesitas, pídesela a un administrador."

    var body: some View {
        EstadoVacioView(
            icono: "lock.fill",
            titulo: "Sin permiso para ver esto",
            detalle: detalle,
            color: ColorModulo.ambar)
    }
}

// MARK: Encabezado de las pestañas con barra

struct AdminTituloBarra: ViewModifier {
    @Environment(\.piel) private var piel
    let titulo: String

    func body(content: Content) -> some View {
        content
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Text(titulo.uppercased())
                        .font(Tipografia.titulo(22))
                        .foregroundStyle(piel.tinta)
                        .accessibilityAddTraits(.isHeader)
                }
            }
            .toolbarBackground(piel.fondo, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
    }
}

extension View {
    /// Título de pantalla con la letra de la marca, en la barra superior.
    func adminTituloBarra(_ titulo: String) -> some View {
        modifier(AdminTituloBarra(titulo: titulo))
    }
}

struct AdminSeccionTitulo: View {
    @Environment(\.piel) private var piel
    let titulo: String

    var body: some View {
        Text(titulo)
            .font(Tipografia.texto(18, .bold))
            .foregroundStyle(piel.tinta)
            .accessibilityAddTraits(.isHeader)
    }
}

// MARK: Chips

/// Botón de selección en forma de píldora (periodo, estado de orden, próximos/anteriores).
struct AdminChip: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let activo: Bool
    var expandir = false
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            Text(titulo)
                .font(Tipografia.texto(14, activo ? .bold : .medium))
                .foregroundStyle(activo ? piel.sobreDestacado : piel.tinta)
                .lineLimit(1)
                .padding(.horizontal, 14)
                .frame(maxWidth: expandir ? CGFloat.infinity : nil, minHeight: 44)
                .background(activo ? piel.destacado : piel.superficie, in: Capsule())
                .overlay(Capsule().stroke(activo ? piel.destacado : piel.borde, lineWidth: 1))
                .contentShape(Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityAddTraits(activo ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }
}

// MARK: Barra de avance

/// Barra de avance con una marca opcional para lo que «debería ir» por la fecha.
struct AdminBarraAvance: View {
    @Environment(\.piel) private var piel
    let avance: Double
    var esperado: Double? = nil
    let color: Color
    var alto: CGFloat = 8

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(piel.borde)
                Capsule()
                    .fill(color)
                    .frame(width: anchoRelleno(total: geo.size.width))
                if let esperado {
                    Rectangle()
                        .fill(piel.tinta)
                        .frame(width: 2, height: alto + 6)
                        .offset(x: geo.size.width * CGFloat(min(max(esperado, 0), 1)) - 1)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .frame(height: alto + 6)
        .accessibilityHidden(true)
    }

    private func anchoRelleno(total: CGFloat) -> CGFloat {
        let fraccion = CGFloat(min(max(avance, 0), 1))
        if fraccion <= 0 { return 0 }
        return max(alto, total * fraccion)
    }
}

// MARK: Variación contra el periodo anterior

/// Flecha y porcentaje contra el periodo anterior. No depende solo del color: lleva flecha y texto.
struct AdminVariacionView: View {
    @Environment(\.piel) private var piel
    let kpi: AdminKpi
    let comparacion: String
    /// Sobre la tarjeta oscura el gris neutro cambia a un tono claro.
    var sobreOscuro = false

    private var color: Color {
        if kpi.tendencia == .sube || kpi.tendencia == .baja {
            // Sobre fondo negro se usan los verdes y rojos claros de la piel oscura (más contraste).
            let base: Piel = sobreOscuro ? Pieles.comprador : piel
            return kpi.tono.color(base)
        }
        return sobreOscuro ? piel.sobreDestacado.opacity(0.75) : piel.tintaSuave
    }

    private var icono: String {
        switch kpi.tendencia {
        case .sube: return "arrow.up.right"
        case .baja: return "arrow.down.right"
        case .igual, .sinReferencia: return "minus"
        }
    }

    private var texto: String {
        switch kpi.tendencia {
        case .sube, .baja:
            return "\(kpi.variacionTexto ?? "") \(comparacion)"
        case .igual:
            return "Igual \(comparacion)"
        case .sinReferencia:
            return "Sin periodo anterior con qué comparar"
        }
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Image(systemName: icono)
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(color)
            Text(texto)
                .font(Tipografia.texto(12, .semibold))
                .foregroundStyle(color)
                .lineLimit(2)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Tarjeta de indicador

struct AdminKpiTile: View {
    @Environment(\.piel) private var piel
    let icono: String
    let color: Color
    let titulo: String
    let valor: String
    let kpi: AdminKpi
    let comparacion: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                IconoCuadro(sistema: icono, color: color, lado: 28)
                Text(titulo)
                    .font(Tipografia.texto(13, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
            }
            Text(valor)
                .font(Tipografia.cifra(24))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            AdminVariacionView(kpi: kpi, comparacion: comparacion)
        }
        .frame(minHeight: 108, alignment: .topLeading)
        .tarjeta(piel, relleno: 14)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Renglón de dato (título a la izquierda, valor a la derecha)

struct AdminFilaDato: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    var destacado = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(titulo)
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
            Spacer(minLength: 8)
            Text(valor)
                .font(destacado ? Tipografia.cifra(18) : Tipografia.texto(15, .semibold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.trailing)
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }
}

/// Dato corto para las rejillas del detalle de un evento.
struct AdminMiniDato: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    let color: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(titulo)
                .font(Tipografia.texto(13, .semibold))
                .foregroundStyle(piel.tintaSuave)
            Text(valor)
                .font(Tipografia.cifra(22))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .tarjeta(piel, relleno: 14)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Botón de cerrar para las hojas

struct AdminBotonCerrar: View {
    @Environment(\.dismiss) private var cerrar
    @Environment(\.piel) private var piel

    var body: some View {
        Button {
            cerrar()
        } label: {
            Image(systemName: "xmark.circle.fill")
                .font(.system(size: 28))
                .foregroundStyle(piel.tintaSuave)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Cerrar")
    }
}

// MARK: Indicador «En vivo»

struct AdminIndicadorVivo: View {
    let texto: String
    let color: Color

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 8, height: 8)
            Text(texto)
                .font(Tipografia.texto(12, .semibold).monospacedDigit())
                .foregroundStyle(color)
                .lineLimit(1)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(color.opacity(0.14), in: Capsule())
        .accessibilityElement(children: .combine)
    }
}
