import SwiftUI

// «Cerrar sesión» y «Cancelar»: UN solo botón, UNA sola hoja y UN solo borde de control para todos los perfiles
// (capataz, ronda 6: antes había tres rojos distintos —4,65:1 en la taquilla, 5,44:1 en el promotor, 6,47:1 en la puerta—,
// el contorno de los botones secundarios valía 1,17:1 contra el fondo y, con el teléfono acostado, salía una alerta del
// sistema en vez de la hoja).
//
// Cómo se usa (cualquier pantalla de cualquier perfil):
//
//     @State private var saliendo = false
//     ...
//     BotonCerrarSesion(cargando: cerrando) { saliendo = true }
//     ...
//     .hojaCerrarSesion($saliendo, perfil: sesion.perfilActivo, aviso: nil) { cerrarLaSesion() }
//
// `PerfilEquipoView` ya lo trae puesto: Admin, Comprador, Promotor, Puerta y Taquilla lo heredan sin hacer nada.

enum ControlesComunes {
    /// El único rojo de «Cerrar sesión» en toda la app (relleno de la hoja y borde del botón). Con letra blanca llega a 4,98:1
    /// y contra el fondo y la superficie de las seis pieles queda entre 3,36:1 y 4,57:1 (un borde necesita 3:1).
    static let rojoCierre: UInt32 = 0xD32F2F

    /// Contraste mínimo de la forma de un control (borde de un botón, de un campo): WCAG 1.4.11, 3:1.
    static let minimoBordeDeControl: Double = 3.0

    /// El borde de un control: el borde de la piel (pensado para separar tarjetas, ≈1,2:1) aclarado u oscurecido lo justo
    /// para llegar a `minimoBordeDeControl` contra el fondo Y contra la superficie, que es donde se apoya un botón.
    static func bordeDeControl(borde: UInt32, fondo: UInt32, superficie: UInt32) -> UInt32 {
        let sobreFondo: UInt32 = colorLegible(base: borde, sobre: fondo, minimo: minimoBordeDeControl)
        return colorLegible(base: sobreFondo, sobre: superficie, minimo: minimoBordeDeControl)
    }

    /// El texto blanco sobre el rojo de cierre de sesión.
    static var contrasteTextoSobreRojo: Double {
        contrasteWcag(0xFFFFFF, rojoCierre)
    }
}

extension Piel {
    /// El borde de los botones y campos de esta piel (≥3:1 contra su fondo y su superficie). Para separar tarjetas y filas
    /// sigue sirviendo `borde`, que es más discreto.
    var bordeControlHex: UInt32 {
        ControlesComunes.bordeDeControl(borde: hex.borde, fondo: hex.fondo, superficie: hex.superficie)
    }

    var bordeControl: Color {
        Color(hex: bordeControlHex)
    }

    /// El rojo único de «Cerrar sesión».
    var rojoCierre: Color {
        Color(hex: ControlesComunes.rojoCierre)
    }
}

// MARK: Cancelar

/// El botón «Cancelar» de todas las hojas: secundario, con el borde de control.
struct BotonCancelar: View {
    var titulo = "Cancelar"
    var accion: () -> Void

    var body: some View {
        BotonBT(titulo: titulo, estilo: .secundario, accion: accion)
            .accessibilityIdentifier("hoja.cancelar")
    }
}

// MARK: Botón de la página

/// «Cerrar sesión» en la página de Perfil: borde rojo de 2 pt, ícono rojo y letra de tinta (el rojo solo no basta para
/// decir qué hace). Mismo alto, borde y color en los cinco perfiles, en iPhone vertical y horizontal y en iPad.
struct BotonCerrarSesion: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado

    /// Mientras la sesión se cierra (sube lo pendiente, borra lo del aparato) el botón enseña un indicador y no responde.
    var cargando = false
    var alto: CGFloat = Alto.boton
    var accion: () -> Void

    var body: some View {
        Button {
            guard !cargando else { return }
            accion()
        } label: {
            HStack(spacing: Esp.s) {
                if cargando {
                    ProgressView().tint(piel.rojoCierre)
                } else {
                    Image(systemName: "rectangle.portrait.and.arrow.right")
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.rojoCierre)
                        .accessibilityHidden(true)
                }
                Text("Cerrar sesión")
                    .font(Tipografia.texto(16, .bold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
            }
            .padding(.horizontal, Esp.m)
            .frame(maxWidth: .infinity, minHeight: alto)
            .background {
                RoundedRectangle(cornerRadius: Radio.boton, style: .continuous)
                    .stroke(piel.rojoCierre, lineWidth: 2)
            }
            .contentShape(Rectangle())
            .opacity(habilitado ? 1 : 0.55)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Cerrar sesión")
        .accessibilityIdentifier("perfil.cerrarSesion")
    }
}

// MARK: Hoja de confirmación

/// La hoja «¿Cerrar sesión?»: SIEMPRE una hoja (también con el teléfono acostado, donde antes salía una alerta del sistema),
/// con el contenido en una columna centrada de hasta 520 pt, el botón rojo único y «Cancelar».
@MainActor
struct HojaCerrarSesion: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let perfil: Perfil
    let aviso: String?
    let alConfirmar: () -> Void

    private var mensaje: String {
        TextosSalida.mensaje(perfil: perfil, aparato: TextosSalida.aparatoActual(), aviso: aviso)
    }

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.m) {
                Text("¿Cerrar sesión?")
                    .font(Tipo.subtitulo)
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(mensaje)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                VStack(spacing: Esp.s) {
                    botonConfirmar
                    BotonCancelar { cerrar() }
                }
                .padding(.top, Esp.s)
            }
            .frame(maxWidth: 520, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
    }

    private var botonConfirmar: some View {
        Button {
            cerrar()
            alConfirmar()
        } label: {
            Text("Cerrar sesión")
                .font(Tipografia.texto(16, .bold))
                .foregroundStyle(Color.white)
                .lineLimit(2)
                .multilineTextAlignment(.center)
                .padding(.horizontal, Esp.m)
                .frame(maxWidth: .infinity, minHeight: Alto.boton)
                .background(piel.rojoCierre, in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Cerrar sesión")
        .accessibilityIdentifier("cerrarSesion.confirmar")
    }
}

extension View {
    /// La hoja «¿Cerrar sesión?» de todos los perfiles. `aviso` es la advertencia propia del perfil (una caja abierta, escaneos
    /// sin enviar…); `alConfirmar` corre después de cerrar la hoja.
    func hojaCerrarSesion(
        _ presentada: Binding<Bool>,
        perfil: Perfil,
        aviso: String? = nil,
        alConfirmar: @escaping () -> Void
    ) -> some View {
        sheet(isPresented: presentada) {
            HojaCerrarSesion(perfil: perfil, aviso: aviso, alConfirmar: alConfirmar)
        }
    }
}
