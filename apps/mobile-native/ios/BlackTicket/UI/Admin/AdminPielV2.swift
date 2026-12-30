import SwiftUI

// Sistema v2 (Noche / Marfil) para el admin y el promotor, sin tocar `UI/Comun` ni `RootView`.
//
// `RootView` monta cada interfaz con su piel de siempre (`.conPiel(.admin)` / `.conPiel(.promotor)`). Aquí, DENTRO de cada
// raíz, se cambia esa piel por la v2 del comprador: Noche si la pantalla se ve oscura y Marfil si se ve clara. Así `BotonBT`,
// `FilaBT`, `ChipBT`, `GrupoBT`, los estados vacíos y las tarjetas (que ya saben pintarse en v2 cuando `piel.v2`) salen con
// la marca única, y el dorado queda como el color de la acción.
//
// El esquema (claro/oscuro) lo decide quien monta la raíz: el admin sigue a «Apariencia» (Automática, Clara, Oscura). El
// promotor hoy se monta forzado a claro (`Pieles.tieneVariantes(.promotor)` es falso), así que se ve en Marfil; cuando esa
// línea de `Temas.swift` cambie, esta misma envoltura lo pinta en Noche sin tocar nada aquí.

/// La piel v2 que corresponde al esquema con el que se ve la pantalla.
struct AdminPielV2: ViewModifier {
    @Environment(\.colorScheme) private var esquema

    func body(content: Content) -> some View {
        let piel: Piel = AdminPielV2.piel(oscuro: esquema == .dark)
        content
            .environment(\.piel, piel)
            .tint(piel.acento)
            .background(piel.fondo.ignoresSafeArea())
    }

    /// Noche (la piel oscura de la marca) o Marfil (la clara).
    static func piel(oscuro: Bool) -> Piel {
        oscuro ? Pieles.comprador : Pieles.compradorMarfil
    }
}

extension View {
    /// Pinta la pantalla con la piel v2 (Noche o Marfil según el esquema). Va dentro de la raíz del admin o del promotor.
    func pielV2() -> some View {
        modifier(AdminPielV2())
    }
}

// MARK: Marco de las hojas

/// Lo que hace la «X» de una hoja en lugar de cerrarla sin más: la hoja que tiene algo escrito pregunta «¿Descartar?» primero.
/// Sin valor, la «X» cierra como siempre.
private struct AdminAlCerrarClave: EnvironmentKey {
    static let defaultValue: (() -> Void)? = nil
}

extension EnvironmentValues {
    var adminAlCerrar: (() -> Void)? {
        get { self[AdminAlCerrarClave.self] }
        set { self[AdminAlCerrarClave.self] = newValue }
    }
}

extension View {
    /// La «X» de `AdminHojaMarco` llama a `accion` en lugar de cerrar. Va sobre la hoja (`AdminHojaMarco` o quien la envuelva).
    func adminAlCerrar(_ accion: @escaping () -> Void) -> some View {
        environment(\.adminAlCerrar, accion)
    }
}

/// La hoja de las acciones del admin y del promotor: título, botón de cerrar de 48 pt y un contenido que se desplaza en una
/// columna legible y centrada (en iPad no se estira). Siempre alta: a media altura cortaba el contenido.
struct AdminHojaMarco<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.adminAlCerrar) private var alCerrar

    let titulo: String
    var subtitulo: String? = nil
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(spacing: 0) {
            HStack(alignment: .top, spacing: Esp.m) {
                VStack(alignment: .leading, spacing: 2) {
                    // El mismo título grande de «Publicación»: todas las hojas del evento abren igual.
                    Text(titulo)
                        .v4(.titulo)
                        .foregroundStyle(piel.v4.tx)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if let subtitulo, !subtitulo.isEmpty {
                        // «Hoy: 10 % · mín $15 · máx $250»: si no cabe, un dato por renglón; ningún monto queda solo.
                        Group {
                            if subtitulo.contains(" · ") {
                                V4Renglones(linea: subtitulo)
                            } else {
                                Text(subtitulo).lineLimit(2)
                            }
                        }
                        .font(BtLetra.callout.v4Font)
                        .foregroundStyle(colores.text2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                V4BotonRedondo(glifo: "x", etiqueta: "Cerrar", peso: .negrita, lado: 48) {
                    if let alCerrar { alCerrar() } else { cerrar() }
                }
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, V4Espacio.s6)
            .padding(.bottom, Esp.s)
            .v4CabeceraFundida()
            ScrollView {
                VStack(alignment: .leading, spacing: BtEspacio.grupo) {
                    contenido()
                }
                .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, Esp.margen)
                .padding(.top, Esp.s)
                .padding(.bottom, Esp.xl)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .v4Fondo()
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }
}

// MARK: Piezas chicas

/// Un título de grupo (como el de `GrupoBT`) para las tarjetas propias.
struct AdminV2TituloGrupo: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        Text(texto)
            .font(Tipo.secundarioNegrita)
            .foregroundStyle(piel.tintaSuave)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Una pastilla de estado: punto de color + palabra. El color solo dice estado (verde, ámbar, rojo) y nunca va solo.
struct AdminV2Estado: View {
    @Environment(\.piel) private var piel
    let texto: String
    let tono: AdminTono

    private var color: Color {
        let colores: BtColores = piel.bt
        switch tono {
        case .exito: return colores.success
        case .aviso: return colores.warn
        case .peligro: return colores.danger
        case .neutro: return colores.text2
        }
    }

    private var lavado: Color {
        let colores: BtColores = piel.bt
        switch tono {
        case .exito: return colores.successWash
        case .aviso: return colores.warnWash
        case .peligro: return colores.dangerWash
        case .neutro: return colores.surface3
        }
    }

    var body: some View {
        HStack(spacing: Esp.mini + 2) {
            Circle().fill(color).frame(width: 8, height: 8).accessibilityHidden(true)
            Text(texto)
                .font(BtFuente.captionSemibold)
                .foregroundStyle(color)
                .lineLimit(1)
        }
        .padding(.horizontal, Esp.s + 2)
        .padding(.vertical, Esp.mini + 1)
        .background(lavado, in: Capsule())
        .accessibilityElement(children: .combine)
    }
}

/// El aviso de una hoja (info, aviso, error) con el fondo lavado de su color. Para lo que no es una tarjeta de datos.
struct AdminV2Aviso: View {
    enum Tipo { case info, aviso, error, exito }

    @Environment(\.piel) private var piel
    let texto: String
    var tipo: Tipo = .info
    var icono: String? = nil

    private var color: Color {
        let colores: BtColores = piel.bt
        switch tipo {
        case .info: return colores.info
        case .aviso: return colores.warn
        case .error: return colores.danger
        case .exito: return colores.success
        }
    }

    private var lavado: Color {
        let colores: BtColores = piel.bt
        switch tipo {
        case .info: return colores.infoWash
        case .aviso: return colores.warnWash
        case .error: return colores.dangerWash
        case .exito: return colores.successWash
        }
    }

    private var iconoFinal: String {
        if let icono { return icono }
        switch tipo {
        case .info: return "ph_info"
        case .aviso: return "ph_warning"
        case .error: return "ph_warning_circle"
        case .exito: return "ph_check_circle"
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: Esp.s + 4) {
            IconoBT(iconoFinal, tam: 20).foregroundStyle(color)
            Text(texto)
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.text1)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(Esp.m)
        .background(lavado, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// Una cifra con su etiqueta, para las tarjetas de las hojas (la etiqueta arriba, la cifra grande, un apoyo abajo).
struct AdminV2Cifra: View {
    @Environment(\.piel) private var piel
    let etiqueta: String
    let valor: String
    var apoyo: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(etiqueta)
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
                .lineLimit(2)
            Text(valor)
                .btRol(BtLetra.figure)
                .foregroundStyle(piel.bt.text1)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            if let apoyo, !apoyo.isEmpty {
                Text(apoyo)
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text3)
                    .lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Renglón plano (rediseño 20-12-2026)

/// Un renglón de lista sin caja: un filete arriba y aire a los lados del texto. Con `resaltado` (el elegido en el panel de una tableta)
/// lleva un fondo tenue. Sustituye a la tarjeta de cada orden y de cada evento: una lista de cajas se leía como paredes.
struct AdminRenglonPlanoModificador: ViewModifier {
    @Environment(\.piel) private var piel
    var resaltado = false

    func body(content: Content) -> some View {
        content
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                if resaltado {
                    RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
                        .fill(piel.seleccionRelleno.opacity(0.16))
                }
            }
            .overlay(alignment: .top) {
                Rectangle().fill(piel.borde).frame(height: 1)
            }
    }
}

extension View {
    func renglonPlano(resaltado: Bool = false) -> some View {
        modifier(AdminRenglonPlanoModificador(resaltado: resaltado))
    }
}
