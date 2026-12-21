import AuthenticationServices
import SwiftUI

// Los botones de «Continuar con Apple» y «Continuar con Google», y el bloque que los junta con el separador «o».
// Apple va arriba y con el botón del sistema (lo exige su guía de diseño); Google con su marca sin cambios.

/// El botón oficial de Apple («Continuar con Apple»). En Noche, el botón blanco; en Marfil, el blanco con filo (lámina 24). La
/// pastilla es del alto del botón (esquinas a la mitad).
struct BotonAppleSistema: UIViewRepresentable {
    var oscuro = true
    var accion: () -> Void

    func makeCoordinator() -> Coordinador {
        Coordinador(accion: accion)
    }

    func makeUIView(context: Context) -> ASAuthorizationAppleIDButton {
        let boton = ASAuthorizationAppleIDButton(type: .continue, style: oscuro ? .white : .whiteOutline)
        boton.cornerRadius = Alto.boton / 2
        boton.addTarget(context.coordinator, action: #selector(Coordinador.tocar), for: .touchUpInside)
        return boton
    }

    func updateUIView(_ boton: ASAuthorizationAppleIDButton, context: Context) {
        context.coordinator.accion = accion
    }

    final class Coordinador: NSObject {
        var accion: () -> Void

        init(accion: @escaping () -> Void) {
            self.accion = accion
        }

        @objc func tocar() {
            accion()
        }
    }
}

/// «Continuar con Google»: la «G» de cuatro colores sin cambios y los colores de marca de Google
/// (claro: blanco con borde #747775 y texto #1F1F1F; oscuro: #131314 con borde #8E918F y texto #E3E3E3).
struct BotonGoogle: View {
    let titulo: String
    /// Las pantallas de acceso son oscuras; la hoja de «Eliminar mi cuenta» sigue la piel del perfil.
    var oscuro = true
    /// Esquinas a la mitad del alto (Entrar y Crear cuenta, lámina 24); sin ella, las esquinas de los demás botones.
    var pastilla = false
    var cargando = false
    var accion: () -> Void

    private var forma: AnyShape {
        pastilla
            ? AnyShape(Capsule(style: .continuous))
            : AnyShape(RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
    }

    private var relleno: Color { oscuro ? Color(hex: 0x131314) : Color.white }
    private var borde: Color { oscuro ? Color(hex: 0x8E918F) : Color(hex: 0x747775) }
    private var texto: Color { oscuro ? Color(hex: 0xE3E3E3) : Color(hex: 0x1F1F1F) }

    var body: some View {
        Button {
            guard !cargando else { return }
            accion()
        } label: {
            HStack(spacing: Esp.s) {
                if cargando {
                    ProgressView().tint(texto)
                } else {
                    Image("GoogleG")
                        .renderingMode(.original)
                        .resizable()
                        .scaledToFit()
                        .frame(width: 20, height: 20)
                        .accessibilityHidden(true)
                }
                // Igual que el botón de Apple (UIKit): letra fija de ≈ 19 pt, un solo renglón y 56 pt de alto. Con letra grande
                // del sistema el texto ya no parte en dos renglones ni el botón queda más alto que el de Apple (AUTH-R3-06).
                Text(titulo)
                    .font(Tipografia.fijo(19, .semibold))
                    .foregroundStyle(texto)
                    .lineLimit(1)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.7)
            }
            .padding(.horizontal, Esp.m)
            .frame(maxWidth: .infinity)
            .frame(height: Alto.boton)
            .background(forma.fill(relleno))
            .overlay(forma.stroke(borde, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(titulo)
    }
}

/// Una línea con «o» en medio, entre los botones sociales y el formulario.
struct SeparadorO: View {
    @Environment(\.piel) private var piel

    var body: some View {
        HStack(spacing: Esp.m) {
            Rectangle().fill(piel.v4.line2).frame(height: 1)
            Text("o").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx3)
            Rectangle().fill(piel.v4.line2).frame(height: 1)
        }
        .padding(.vertical, Esp.s)
        .accessibilityHidden(true)
    }
}

/// Apple arriba y Google debajo, cada uno solo si el servidor lo atiende (`DisponibilidadSocial`), y el separador «o». Sin
/// ningún proveedor no pinta nada: ni botones ni separador ni hueco.
@MainActor
struct BloqueSocialView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel

    let modelo: AuthModelo
    /// `false` cuando el bloque va debajo del formulario (el separador va ARRIBA de los botones).
    var separadorAbajo = true
    /// `false` cuando el formulario va en otra columna (un teléfono acostado): no hay nada que separar.
    var conSeparador = true
    /// Solo este proveedor: con la sesión vencida se le ofrece a la persona únicamente aquel con el que había entrado.
    var solo: ProveedorSocial? = nil

    private var visibles: [ProveedorSocial] { DisponibilidadSocial.compartida.visibles(solo: solo) }

    var body: some View {
        let proveedores: [ProveedorSocial] = visibles
        if !proveedores.isEmpty {
            VStack(spacing: Esp.s) {
                if conSeparador && !separadorAbajo { SeparadorO() }
                if proveedores.contains(.apple) {
                    BotonAppleSistema(oscuro: piel.oscura) { tocar(.apple) }
                        .id(piel.oscura)
                        .frame(height: Alto.boton)
                        .accessibilityLabel("Continuar con Apple")
                }
                if proveedores.contains(.google) {
                    BotonGoogle(titulo: "Continuar con Google", oscuro: piel.oscura, pastilla: true, cargando: modelo.ocupadoSocial == .google) {
                        tocar(.google)
                    }
                }
                if conSeparador && separadorAbajo { SeparadorO() }
            }
            // Mientras hay una entrada en curso (o la de correo), los botones no reciben otro toque.
            .allowsHitTesting(!modelo.ocupado && modelo.ocupadoSocial == nil)
        }
    }

    private func tocar(_ proveedor: ProveedorSocial) {
        Task { await modelo.entrarSocial(proveedor, sesion: sesion) }
    }
}

/// Apple y Google en el lugar que les toca según la forma de la pantalla de acceso: encima del formulario (teléfono de pie
/// e iPad) o, en un teléfono acostado, bajo el título en la columna de la marca (`lateral`). Cada pantalla lo pone en los dos
/// sitios y solo se dibuja el que corresponde (`AuthDisposicion.socialLateral`).
@MainActor
struct BloqueSocialAcceso: View {
    @Environment(\.formaAuth) private var forma
    @Environment(\.tecladoAuth) private var teclado

    let modelo: AuthModelo
    /// `true` en la columna de la marca; `false` en la del formulario.
    var lateral = false
    var solo: ProveedorSocial? = nil

    var body: some View {
        // Sin proveedores no se dibuja nada, tampoco el margen de arriba: así no queda un hueco donde estaban los botones.
        if AuthDisposicion.mostrarSocial(forma: forma, lateral: lateral, tecladoVisible: teclado)
            && !DisponibilidadSocial.compartida.visibles(solo: solo).isEmpty {
            BloqueSocialView(modelo: modelo, conSeparador: !lateral, solo: solo)
                .padding(.top, lateral ? Esp.m : 0)
        }
    }
}
