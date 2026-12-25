import SwiftUI

// Marco de la interfaz del admin que sigue el ANCHO real de la ventana y no la orientación (ronda 3 del capataz;
// gemela de `AdminApp.kt`/`ComunesEquipo.kt` de Android): con menos de 600 pt, barra abajo; con 600 pt o más (iPad,
// iPhone acostado), riel a la izquierda con los mismos destinos, marcas y avisos. `MarcoConBarra` (UI/Comun) lo usan
// también Promotor, Puerta y Taquilla y no se toca: el admin trae el suyo.
//
// Letra grande: las etiquetas de la barra y del riel crecen con la letra del sistema hasta xxxLarge (1.3 aprox.) y
// van en un solo renglón; el contenido de las pantallas sigue creciendo sin tope.

/// Lo que mide la ventana donde vive el admin (sin el teclado: que se abra el teclado no cambia el acomodo).
private struct AdminTamanoVentana: Equatable {
    var ancho: CGFloat
    var alto: CGFloat
}

private struct AdminTamanoVentanaClave: PreferenceKey {
    static let defaultValue = AdminTamanoVentana(ancho: 0, alto: 0)

    static func reduce(value: inout AdminTamanoVentana, nextValue: () -> AdminTamanoVentana) {
        let siguiente = nextValue()
        if siguiente.ancho > 0 { value = siguiente }
    }
}

/// Barra abajo o riel a la izquierda, según el ancho. Le pasa al contenido las medidas de la ventana completa para
/// que decida, por ejemplo, si Eventos reparte lista y detalle en dos paneles.
@MainActor
struct AdminMarcoAdaptable<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.horizontalSizeClass) private var claseHorizontal
    let items: [ItemPestana]
    @Binding var seleccion: String
    let contenido: (MedidasBT) -> Contenido
    /// Hasta que se mide, se supone un teléfono vertical: el primer cuadro nunca queda vacío.
    @State private var ventana = AdminTamanoVentana(ancho: 390, alto: 844)

    init(
        items: [ItemPestana],
        seleccion: Binding<String>,
        @ViewBuilder contenido: @escaping (MedidasBT) -> Contenido
    ) {
        self.items = items
        self._seleccion = seleccion
        self.contenido = contenido
    }

    /// De `xxLarge` (solo en tableta) hasta el tope del sistema: sube la letra chica, nunca baja la que el usuario subió
    /// (ronda 8, ADM-R6-03: con `xLarge` el texto de 12 pt seguía en 13.4 pt; con `xxLarge` llega a ≈14.9 pt).
    private var rangoDeLetra: ClosedRange<DynamicTypeSize> {
        let minimo: DynamicTypeSize = AdminTabletaR8.tamanoMinimo(
            ancho: ventana.ancho, claseRegular: claseHorizontal == .regular)
        return minimo...DynamicTypeSize.accessibility5
    }

    private var medidas: MedidasBT {
        MedidasBT(ancho: ventana.ancho, alto: ventana.alto, claseRegular: claseHorizontal == .regular)
    }

    var body: some View {
        let actuales = medidas
        let conRiel = actuales.usaRiel
        HStack(spacing: 0) {
            if conRiel {
                if AdminTabletaV4.activo {
                    // El riel flotante del sistema v4 (láminas 139 a 146), el mismo del comprador. Con el teclado abierto en un teléfono
                    // acostado no se encoge ni se corta (ADM-R3-09): sigue con su alto de siempre y el teclado lo cubre.
                    let acostado: Bool = V4RielMedidas.esTelefonoAcostado(alto: actuales.alto)
                    V4AdminRiel(
                        items: items, seleccion: $seleccion, acostado: acostado,
                        alto: actuales.alto
                            - V4RielMedidas.margenSuperior(acostado: acostado) - V4RielMedidas.margenInferior(acostado: acostado)
                    )
                    .padding(.leading, V4RielMedidas.aire)
                    .padding(.trailing, V4RielMedidas.aire)
                    .padding(.top, V4RielMedidas.margenSuperior(acostado: acostado))
                    .padding(.bottom, V4RielMedidas.margenInferior(acostado: acostado))
                    .frame(maxHeight: .infinity)
                    .background(
                        (seleccion == AdminDestino.perfil.rawValue ? piel.fondo : piel.v4.bg).ignoresSafeArea(edges: .vertical)
                    )
                    .ignoresSafeArea(.keyboard)
                } else {
                    // Riel de siempre mientras el v4 del iPad está apagado (AdminTabletaV4.activo).
                    AdminRielNavegacion(items: items, seleccion: $seleccion)
                        .ignoresSafeArea(.keyboard)
                }
            }
            // La barra ocupa su propio renglón (no un `safeAreaInset`): ver `BarraInferior.swift`.
            ContenidoConBarraInferior(conRiel: conRiel) {
                // La barra flotante del sistema v4 (Hoy · Eventos · Órdenes · Reportes · Perfil); `AdminBarraNavegacion` queda sin uso en teléfono.
                V4AdminBarra(items: items, seleccion: $seleccion)
            } contenido: {
                contenido(actuales)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // En tableta nada de lo que se lee baja de ~13 pt (ADM-R4-04): la letra del sistema sube hasta `xLarge` si estaba más
        // abajo; si el usuario eligió una mayor, se respeta. En teléfono el mínimo es el más chico (no cambia nada).
        .dynamicTypeSize(rangoDeLetra)
        .background(piel.fondo.ignoresSafeArea())
        .background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(
                    key: AdminTamanoVentanaClave.self,
                    value: AdminTamanoVentana(ancho: geo.size.width, alto: geo.size.height))
            }
            .ignoresSafeArea(.keyboard)
        )
        .onPreferenceChange(AdminTamanoVentanaClave.self) { (nuevo: AdminTamanoVentana) in
            if nuevo.ancho > 0 && nuevo != ventana { ventana = nuevo }
        }
    }
}

// MARK: Un destino (ícono a color y su nombre en un renglón)

private struct AdminDestinoBoton: View {
    @Environment(\.piel) private var piel
    let item: ItemPestana
    let activo: Bool
    /// TQ5-11: el nombre de la pestaña se lee de pie y a un brazo de distancia: 13 pt en la barra de abajo y 14 pt en el riel
    /// (antes 11-12). Con letra grande del sistema la barra sigue acotada (`xxxLarge`) y el texto baja hasta un 80 %.
    var tamano: CGFloat = 13
    let accion: () -> Void

    var body: some View {
        Button {
            if !activo { Haptica.toque(.light) }
            accion()
        } label: {
            VStack(spacing: Esp.mini) {
                Image(systemName: item.icono)
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(item.color)
                    // Alto fijo: cada símbolo mide distinto y, sin él, las etiquetas quedaban a distinta altura (ADM-13).
                    .frame(height: 26)
                Text(item.titulo)
                    // Taquilla y puerta (quioscos): el nombre del destino nunca baja de 16 pt, ni encogido ni cortado.
                    .font(Tipografia.texto(TamanosQuiosco.tamano(tamano, quiosco: piel.esQuiosco), activo ? .bold : .medium))
                    .foregroundStyle(activo ? piel.tinta : piel.tintaSuave)
                    .lineLimit(piel.esQuiosco ? 2 : 1)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(piel.esQuiosco ? 1 : 0.8)
            }
            .frame(maxWidth: .infinity, minHeight: Alto.fila)
            .background(
                RoundedRectangle(cornerRadius: Radio.campo, style: .continuous)
                    .fill(activo ? item.color.opacity(0.16) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(item.titulo)
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}

// MARK: Barra de abajo (menos de 600 pt)

struct AdminBarraNavegacion: View {
    @Environment(\.piel) private var piel
    let items: [ItemPestana]
    @Binding var seleccion: String

    var body: some View {
        HStack(spacing: Esp.mini) {
            ForEach(items) { (item: ItemPestana) in
                AdminDestinoBoton(item: item, activo: item.id == seleccion) {
                    seleccion = item.id
                }
            }
        }
        .padding(.horizontal, Esp.s)
        .padding(.top, Esp.mini)
        .padding(.bottom, Esp.mini)
        .background(piel.superficie.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }
}

// MARK: Riel de la izquierda (600 pt o más)

struct AdminRielNavegacion: View {
    @Environment(\.piel) private var piel
    let items: [ItemPestana]
    @Binding var seleccion: String

    /// Ancho del riel: dos pasos de la escala (96 pt).
    private static let ancho: CGFloat = Esp.xxl * 2

    var body: some View {
        VStack(spacing: Esp.s) {
            ForEach(items) { (item: ItemPestana) in
                AdminDestinoBoton(item: item, activo: item.id == seleccion, tamano: 14) {
                    seleccion = item.id
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, Esp.s)
        .padding(.top, Esp.m)
        .frame(width: Self.ancho)
        .frame(maxHeight: .infinity)
        .background(piel.superficie.ignoresSafeArea(edges: [.leading, .vertical]))
        .overlay(alignment: .trailing) {
            Rectangle().fill(piel.borde).frame(width: 1).ignoresSafeArea(edges: .vertical)
        }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }
}
