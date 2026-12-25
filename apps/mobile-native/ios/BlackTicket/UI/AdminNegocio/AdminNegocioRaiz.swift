import SwiftUI

// M-ADMIN-2 (iOS) · La puerta de entrada de todo lo nuevo del Admin de negocio. El agente de Admin solo necesita tres cosas de aquí
// (ver `INTEGRAR-ADMIN-NEGOCIO-IOS.md`): `AdminNegocioRaiz(destino:)` para la pestaña Reportes y las pantallas sueltas,
// `AdminNegocioOrdenesSecciones` para segmentar la pestaña Órdenes y `AdminNegocioPestanas` para saber qué pestañas ve cada rol.
//
// Nada de aquí toca `UI/Admin`: las pantallas leen la piel del entorno (la de Admin ya viene puesta) y la sesión (`SessionStore`).

/// Las pantallas que trae este paquete.
enum AdminNegocioDestino: Equatable {
    /// Pestaña «Reportes»: ventas, ocupación, cupones y —según el rol— liquidaciones y conciliación.
    case reportes
    /// Cola de reembolsos (sección de Órdenes).
    case reembolsos
    /// Compradores armados con las órdenes (sección de Órdenes).
    case compradores
    /// Calendario del mes (Eventos › Calendario).
    case calendario
}

/// La pantalla de un destino. Cada una trae su propia barra de título y su propio `NavigationStack` donde lo necesita.
struct AdminNegocioRaiz: View {
    let destino: AdminNegocioDestino
    /// Solo la plataforma (SUPER_ADMIN) acota a otra organización; `nil` = la de quien entró.
    var organizacionId: String? = nil
    /// Para el calendario empujado desde otra pantalla: enseña «Volver».
    var alAtras: (() -> Void)? = nil

    var body: some View {
        switch destino {
        case .reportes:
            NegReportesView()
        case .reembolsos:
            NegReembolsosView(organizacionId: organizacionId)
        case .compradores:
            NegCompradoresView(organizacionId: organizacionId)
        case .calendario:
            NegCalendarioView(organizacionId: organizacionId, alAtras: alAtras)
        }
    }
}

/// La pestaña Órdenes con sus secciones: «Órdenes» es lo que ya había (la pone quien llama) y se le suman «Reembolsos» y
/// «Compradores» según el rol. Con una sola sección disponible no se dibuja el selector.
struct AdminNegocioOrdenesSecciones<Ordenes: View>: View {
    @Environment(\.piel) private var piel

    let rol: String?
    /// Con el diseño v4 (teléfono): el título grande y el selector segmentado de la maqueta en lugar de los chips de siempre.
    var v4 = false
    /// iPad acostado (lista y orden juntas): el encabezado v4 se queda sobre la lista, a la izquierda y de su ancho, en vez de
    /// centrarse en 720 pt sobre las dos columnas. `nil` = como en el teléfono.
    var anchoEncabezado: CGFloat? = nil
    @ViewBuilder var ordenes: () -> Ordenes

    @State private var seccion: NegSeccionOrdenes = .ordenes

    private var disponibles: [NegSeccionOrdenes] { NegSeccionOrdenes.deRol(rol) }

    var body: some View {
        Group {
            switch seccionVigente {
            case .ordenes:
                ordenes()
            case .reembolsos:
                NegReembolsosView()
            case .compradores:
                NegCompradoresView()
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if disponibles.count > 1 && v4 {
                encabezadoV4
            } else if disponibles.count > 1 {
                VStack(alignment: .leading, spacing: 0) {
                    // El título de la pestaña, como «EVENTOS» u «HOY»: Reembolsos y Compradores ya traen el suyo debajo.
                    if seccionVigente == .ordenes {
                        Text("ÓRDENES")
                            .font(Tipografia.titulo(26))
                            .foregroundStyle(piel.tinta)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                            .padding(.horizontal, Esp.margen)
                            .padding(.top, Esp.s)
                            .accessibilityAddTraits(.isHeader)
                            .accessibilityIdentifier("admin.ordenes.titulo")
                    }
                    NegChips(opciones: disponibles, elegido: seccionVigente, titulo: { (s: NegSeccionOrdenes) -> String in s.titulo }) {
                        (s: NegSeccionOrdenes) in seccion = s
                    }
                    .padding(.vertical, Esp.s)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(piel.fondo)
            }
        }
    }

    /// «Órdenes» en grande (solo en la lista de órdenes: Reembolsos y Compradores traen su título) y el selector segmentado.
    private var encabezadoV4: some View {
        let c: V4Colores = piel.v4
        let indice: Binding<Int> = Binding<Int>(
            get: { disponibles.firstIndex(of: seccionVigente) ?? 0 },
            set: { (nuevo: Int) in
                if disponibles.indices.contains(nuevo) { seccion = disponibles[nuevo] }
            })
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            if seccionVigente == .ordenes {
                V4AdminTitulo(titulo: "Órdenes", identificador: "admin.ordenes.titulo") { EmptyView() }
            }
            V4Segmentado(
                opciones: disponibles.map { (s: NegSeccionOrdenes) -> String in s.titulo }, seleccion: indice)
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s2)
        .padding(.bottom, V4Espacio.s3)
        .frame(maxWidth: anchoEncabezado ?? Adaptable.anchoPanel, alignment: .leading)
        .frame(maxWidth: .infinity, alignment: anchoEncabezado == nil ? .center : .leading)
        .background(c.bg.ignoresSafeArea(edges: .top))
    }

    /// Si el rol cambió y la sección elegida ya no está, se cae a la primera que sí.
    private var seccionVigente: NegSeccionOrdenes {
        if disponibles.contains(seccion) { return seccion }
        return disponibles.first ?? .ordenes
    }
}

/// Qué pestañas ve cada rol, con el mismo orden y la misma regla que Android.
enum AdminNegocioPestanas {
    /// En orden: Hoy (si hay reportes) · Eventos (ADMIN y SUPER_ADMIN) · Órdenes (si hay alguna sección) · Reportes · Perfil.
    /// Sin rol conocido (una sesión vieja) quedan Hoy, Eventos, Órdenes y Perfil, y es el API quien decide.
    static func deRol(_ rol: String?) -> [NegPestana] { NegPestana.deRol(rol) }

    /// La pestaña «Reportes» para la barra de abajo del Admin. El `id` es el de `NegPestana.reportes`.
    static let itemReportes = ItemPestana(
        id: NegPestana.reportes.rawValue, titulo: "Reportes", icono: "chart.line.uptrend.xyaxis", color: ColorModulo.verde)

    static func puedeVerCalendario(_ rol: String?) -> Bool { NegPermisos.puedeVerCalendario(rol) }
}
