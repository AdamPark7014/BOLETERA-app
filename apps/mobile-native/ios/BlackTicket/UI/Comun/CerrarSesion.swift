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

/// La misma forma que el «Cancelar» de al lado: píldora en el diseño v4. Uno cuadrado junto a otro redondo parecían de dos apps.
private enum FormaDeCierre {
    static func para(_ piel: Piel) -> AnyShape {
        piel.v2 ? AnyShape(Capsule(style: .continuous)) : AnyShape(RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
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
                // El rojo queda en el ícono y en la confirmación; el borde grueso es solo para taquilla y puerta, por contraste.
                FormaDeCierre.para(piel)
                    .stroke(piel.esQuiosco ? piel.rojoCierre : piel.borde, lineWidth: piel.esQuiosco ? 2 : 1)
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

/// El botón rojo de «Cerrar sesión» de la hoja y del diálogo: letra blanca sobre rojo. En la taquilla y la puerta el rojo se
/// oscurece hasta 7:1 (TR6-01: con el rojo de siempre daba 4.98:1) y lleva el contorno de `rojoCierre` para que la forma del
/// botón siga viéndose contra el fondo oscuro. Un solo botón, con el mismo identificador, en las dos presentaciones.
struct BotonConfirmarCierre: View {
    @Environment(\.piel) private var piel
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            Text("Cerrar sesión")
                .font(Tipografia.texto(16, .bold))
                .foregroundStyle(Color.white)
                .lineLimit(2)
                .multilineTextAlignment(.center)
                .padding(.horizontal, Esp.m)
                .frame(maxWidth: .infinity, minHeight: Alto.boton)
                .background(piel.rellenoCierre, in: FormaDeCierre.para(piel))
                .overlay {
                    if piel.esQuiosco {
                        FormaDeCierre.para(piel)
                            .stroke(piel.rojoCierre, lineWidth: 2)
                    }
                }
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Cerrar sesión")
        .accessibilityIdentifier("cerrarSesion.confirmar")
    }
}

/// El texto de «¿Cerrar sesión?» y sus dos botones. Lo comparten la hoja inferior y el diálogo del teléfono acostado.
@MainActor
struct ContenidoCerrarSesion: View {
    let perfil: Perfil
    let aviso: String?
    let cancelar: () -> Void
    let confirmar: () -> Void
    /// `true` en el diálogo del teléfono acostado: los botones van lado a lado y el texto crece a su alto completo.
    var botonesAlLado = false

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            TextoCerrarSesion(perfil: perfil, aviso: aviso)
            BotonesCerrarSesion(cancelar: cancelar, confirmar: confirmar, botonesAlLado: botonesAlLado)
                .padding(.top, Esp.s)
        }
    }
}

/// El título y el aviso de «¿Cerrar sesión?» (lo que se desplaza cuando no cabe).
@MainActor
struct TextoCerrarSesion: View {
    @Environment(\.piel) private var piel

    let perfil: Perfil
    let aviso: String?

    private var mensaje: String {
        TextosSalida.mensaje(perfil: perfil, aparato: TextosSalida.aparatoActual(), aviso: aviso)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            Text("¿Cerrar sesión?")
                .font(Tipo.subtitulo)
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            Text(mensaje)
                .font(piel.esQuiosco ? Tipografia.texto(18) : Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
        }
        // Título y aviso crecen con el sistema hasta AX2: a AX5 el aviso (≈190 caracteres) no cabe en el teléfono y salía
        // cortado a media frase sobre los botones (ADM-R8-01). Los botones no se acotan: siguen a la letra del usuario.
        .dynamicTypeSize(...DetentesHojaR8.topeLetraDelAviso)
    }
}

/// «Cerrar sesión» (rojo) y «Cancelar». Con letra de accesibilidad van FIJOS debajo del texto (`HojaConPieFijo`).
@MainActor
struct BotonesCerrarSesion: View {
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let cancelar: () -> Void
    let confirmar: () -> Void
    var botonesAlLado = false

    private var cancelarBoton: some View {
        BotonCancelar(accion: cancelar)
    }

    private var confirmarBoton: some View {
        BotonConfirmarCierre(accion: confirmar)
    }

    @ViewBuilder var body: some View {
        if botonesAlLado && !Adaptable.esLetraGrande(tamanoLetra) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Esp.s) {
                    cancelarBoton
                    confirmarBoton
                }
                VStack(spacing: Esp.s) {
                    confirmarBoton
                    cancelarBoton
                }
            }
        } else {
            VStack(spacing: Esp.s) {
                confirmarBoton
                cancelarBoton
            }
        }
    }
}

/// La hoja «¿Cerrar sesión?» (iPhone vertical e iPad): contenido en una columna centrada de hasta 520 pt, el botón rojo único
/// y «Cancelar». Con letra de accesibilidad (ADM-R7-07) va a pantalla alta, el texto se desplaza y los dos botones quedan
/// fijos debajo: antes, en el comprador, la puerta y la taquilla, el aviso llenaba la hoja y los botones no se veían.
@MainActor
struct HojaCerrarSesion: View {
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let perfil: Perfil
    let aviso: String?
    let alConfirmar: () -> Void

    private func confirmarYCerrar() {
        cerrar()
        alConfirmar()
    }

    @ViewBuilder var body: some View {
        if DetentesHojaR8.botonesFijos(letraAccesibilidad: tamanoLetra.isAccessibilitySize) {
            HojaConPieFijo {
                TextoCerrarSesion(perfil: perfil, aviso: aviso)
                    .frame(maxWidth: DialogoCierre.anchoMaximo, alignment: .leading)
                    .frame(maxWidth: .infinity)
            } pie: {
                BotonesCerrarSesion(cancelar: { cerrar() }, confirmar: { confirmarYCerrar() })
                    .frame(maxWidth: DialogoCierre.anchoMaximo)
                    .frame(maxWidth: .infinity)
            }
        } else {
            HojaAjustada {
                ContenidoCerrarSesion(
                    perfil: perfil,
                    aviso: aviso,
                    cancelar: { cerrar() },
                    confirmar: { confirmarYCerrar() }
                )
                .frame(maxWidth: DialogoCierre.anchoMaximo, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
        }
    }
}

/// «¿Cerrar sesión?» con el teléfono acostado (ADM-R6-07, PR6-04): la hoja ocupaba TODA la pantalla casi vacía. Aquí es un
/// diálogo centrado de hasta 520 pt, sobre un fondo oscurecido que al tocarse cancela. El texto de la puerta («Hay N escaneos
/// sin enviar…») se ve completo: si no cabe en el alto, el diálogo se desplaza por dentro y nunca corta una línea.
/// OJO: el fondo oscurecido cubre el área del perfil, no el riel lateral (la hoja del sistema sí lo cubría).
@MainActor
struct DialogoCerrarSesion: View {
    @Environment(\.piel) private var piel

    let perfil: Perfil
    let aviso: String?
    let cancelar: () -> Void
    let confirmar: () -> Void

    private var tarjeta: some View {
        ContenidoCerrarSesion(
            perfil: perfil, aviso: aviso, cancelar: cancelar, confirmar: confirmar, botonesAlLado: true
        )
        .padding(Esp.l)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            ZStack {
                Color.black.opacity(0.55)
                    .ignoresSafeArea()
                    .contentShape(Rectangle())
                    .onTapGesture { cancelar() }
                    .accessibilityHidden(true)
                ViewThatFits(in: .vertical) {
                    tarjeta
                    ScrollView { tarjeta }
                }
                .frame(maxWidth: DialogoCierre.anchoMaximo)
                .frame(maxHeight: DialogoCierre.altoMaximo(disponible: geo.size.height))
                .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.hoja, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: Radio.hoja, style: .continuous)
                        .stroke(piel.tintaSuave.opacity(0.45), lineWidth: 1.5)
                )
                .padding(.horizontal, Esp.m)
                .accessibilityAddTraits(.isModal)
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
    }
}

/// Presenta «¿Cerrar sesión?»: la hoja inferior de siempre, o el diálogo centrado si el teléfono está acostado.
private struct PresentacionCerrarSesion: ViewModifier {
    @Environment(\.verticalSizeClass) private var claseVertical

    @Binding var presentada: Bool
    let perfil: Perfil
    let aviso: String?
    let alConfirmar: () -> Void

    private var comoDialogo: Bool {
        DialogoCierre.usaDialogo(alturaCompacta: claseVertical == .compact)
    }

    private var comoHoja: Binding<Bool> {
        Binding<Bool>(
            get: { presentada && !comoDialogo },
            set: { (nuevo: Bool) in presentada = nuevo })
    }

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: comoHoja) {
                HojaCerrarSesion(perfil: perfil, aviso: aviso, alConfirmar: alConfirmar)
            }
            .overlay {
                if presentada && comoDialogo {
                    DialogoCerrarSesion(
                        perfil: perfil,
                        aviso: aviso,
                        cancelar: { presentada = false },
                        confirmar: {
                            presentada = false
                            alConfirmar()
                        })
                }
            }
    }
}

extension View {
    /// La hoja «¿Cerrar sesión?» de todos los perfiles. `aviso` es la advertencia propia del perfil (una caja abierta, escaneos
    /// sin enviar…); `alConfirmar` corre después de cerrar la hoja. Con el teléfono acostado sale un diálogo centrado.
    func hojaCerrarSesion(
        _ presentada: Binding<Bool>,
        perfil: Perfil,
        aviso: String? = nil,
        alConfirmar: @escaping () -> Void
    ) -> some View {
        modifier(PresentacionCerrarSesion(
            presentada: presentada, perfil: perfil, aviso: aviso, alConfirmar: alConfirmar))
    }
}
