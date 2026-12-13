import SwiftUI

/// Perfil de la cuenta: quién eres, de qué organización y a qué interfaz puedes pasar.
/// Lo comparten comprador, admin, promotor, taquilla y puerta para que cambiar de interfaz
/// sea siempre el mismo gesto (Android: `ui/PerfilEquipo.kt`).
@MainActor
struct PerfilEquipoView<Extra: View>: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel

    /// Letra más grande para taquilla y puerta.
    let escala: CGFloat
    let extra: () -> Extra

    @State private var confirmandoSalida = false

    init(escala: CGFloat = 1, @ViewBuilder extra: @escaping () -> Extra) {
        self.escala = escala
        self.extra = extra
    }

    var body: some View {
        let usuario = sesion.usuario
        let activo = sesion.perfilActivo
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                EncabezadoPantalla(titulo: "Perfil", tamano: 34 * escala)

                HStack(spacing: 16) {
                    Text(usuario?.iniciales ?? "?")
                        .font(.system(size: 26 * escala, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 72, height: 72)
                        .background(activo.color, in: Circle())
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(usuario?.nombreCompleto ?? "Sin nombre")
                            .font(Tipografia.texto(22 * escala, .bold))
                            .foregroundStyle(piel.tinta)
                        Text(nombreDeRol(usuario?.role))
                            .font(Tipografia.texto(16 * escala))
                            .foregroundStyle(piel.tintaSuave)
                        if let org = usuario?.organizationName {
                            Text(org).font(Tipografia.texto(15 * escala)).foregroundStyle(piel.tintaSuave)
                        }
                    }
                }
                .accessibilityElement(children: .combine)

                VStack(alignment: .leading, spacing: 4) {
                    if let correo = usuario?.email {
                        Label(correo, systemImage: "envelope.fill")
                            .font(Tipografia.texto(15 * escala)).foregroundStyle(piel.tintaSuave)
                    }
                    if let tel = usuario?.phone {
                        Label(tel, systemImage: "phone.fill")
                            .font(Tipografia.texto(15 * escala)).foregroundStyle(piel.tintaSuave)
                    }
                }

                extra()

                if sesion.perfilesAlcanzables.count > 1 {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Cambiar de interfaz")
                            .font(Tipografia.texto(18 * escala, .semibold)).foregroundStyle(piel.tinta)
                        ForEach(sesion.perfilesAlcanzables) { p in
                            filaDePerfil(p, activo: p == activo)
                        }
                    }
                }

                BotonSecundario(titulo: "Cerrar sesión", icono: "rectangle.portrait.and.arrow.right", color: piel.peligro, alto: 52 * escala, tamano: 16 * escala) {
                    confirmandoSalida = true
                }

                Text("Black Ticket · versión \(VersionApp.texto)")
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
                    .frame(maxWidth: .infinity)
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 24)
        }
        .background(piel.fondo.ignoresSafeArea())
        .sheet(isPresented: $confirmandoSalida) {
            HojaCerrarSesion {
                confirmandoSalida = false
                sesion.cerrarSesion()
            }
        }
    }

    private func filaDePerfil(_ p: Perfil, activo: Bool) -> some View {
        Button {
            if !activo {
                Haptica.toque(.medium)
                sesion.elegirPerfil(p)
            }
        } label: {
            HStack(spacing: 14) {
                IconoCuadro(sistema: p.icono, color: p.color, lado: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(p.etiqueta).font(Tipografia.texto(17 * escala, .semibold)).foregroundStyle(piel.tinta)
                    Text(p.descripcion).font(Tipografia.texto(14 * escala)).foregroundStyle(piel.tintaSuave)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if activo {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(p.color).font(.system(size: 22))
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .frame(minHeight: 64)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .stroke(activo ? p.color : piel.borde, lineWidth: activo ? 2 : 1)
            )
        }
        .buttonStyle(EstiloPresionado())
        .disabled(activo)
        .accessibilityLabel("\(p.etiqueta). \(p.descripcion)")
        .accessibilityAddTraits(activo ? .isSelected : [])
    }
}

extension PerfilEquipoView where Extra == EmptyView {
    init(escala: CGFloat = 1) {
        self.init(escala: escala, extra: { EmptyView() })
    }
}

/// Confirmación de cerrar sesión, en una hoja inferior.
private struct HojaCerrarSesion: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let confirmar: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: "rectangle.portrait.and.arrow.right")
                .font(.system(size: 36)).foregroundStyle(piel.peligro).padding(.top, 8)
            Text("¿Cerrar sesión?").font(Tipografia.texto(20, .bold)).foregroundStyle(piel.tinta)
            Text("Para volver a usar la app tendrás que entrar de nuevo. Los boletos guardados en este teléfono se borran.")
                .font(Tipografia.texto(15)).foregroundStyle(piel.tintaSuave).multilineTextAlignment(.center)
            Spacer(minLength: 4)
            BotonPrincipal(titulo: "Cerrar sesión", accion: confirmar)
            BotonSecundario(titulo: "Cancelar") { cerrar() }
        }
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.height(380)])
        .presentationDragIndicator(.visible)
    }
}
