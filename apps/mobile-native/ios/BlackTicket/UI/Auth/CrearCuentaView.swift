import SwiftUI

/// Crear cuenta en dos pasos, como las boleteras grandes: primero quién eres y cómo te contactamos
/// (correo y celular), luego contraseña y aceptar términos. Sin cuenta no hay acceso.
@MainActor
struct CrearCuentaView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    @State private var modelo = AuthModelo()
    @State private var datos = DatosRegistro()
    @State private var paso = 1
    @State private var intentoPaso1 = false
    @State private var legal: PaginaLegal?

    /// Errores del paso 1 (solo se enseñan después del primer intento de continuar).
    private var errores: ErroresRegistro { ValidadorRegistro.validar(datos) }

    private var paso1Valido: Bool {
        errores.nombre == nil && errores.apellido == nil && errores.correo == nil && errores.celular == nil
    }

    private var paso2Valido: Bool {
        errores.contrasena == nil && datos.aceptaTerminos
    }

    var body: some View {
        ZStack {
            FondoAcceso()
            VStack(spacing: 0) {
                barraSuperior
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        encabezado
                        if paso == 1 { paso1 } else { paso2 }
                        if let error = modelo.error {
                            BannerAviso(texto: error, tipo: .error)
                        }
                    }
                    .padding(.horizontal, 28)
                    .padding(.top, 8)
                    .padding(.bottom, 16)
                }
                .scrollDismissesKeyboard(.interactively)
                pie
            }
        }
        .navigationBarBackButtonHidden(true)
        .toolbar(.hidden, for: .navigationBar)
        .sheet(item: $legal) { pagina in
            VistaSafari(url: pagina.url).ignoresSafeArea()
        }
    }

    // MARK: Partes

    private var barraSuperior: some View {
        HStack {
            Button {
                if paso == 2 {
                    paso = 1
                    modelo.error = nil
                } else {
                    cerrar()
                }
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "chevron.left").font(.system(size: 16, weight: .semibold))
                    Text(paso == 2 ? "Atrás" : "Entrar").font(Tipografia.texto(16, .semibold))
                }
                .foregroundStyle(Marca.doradoSuave)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            Spacer()
        }
        .padding(.horizontal, 20)
        .padding(.top, 4)
    }

    private var encabezado: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("PASO \(paso) DE 2")
                .font(Tipografia.texto(13, .semibold))
                .foregroundStyle(Marca.doradoSuave)
                .tracking(1.5)
            Text(paso == 1 ? "CREA TU CUENTA" : "PROTEGE TU CUENTA")
                .font(Tipografia.titulo(42))
                .foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Text(paso == 1
                 ? "Tus boletos quedan en tu perfil y los ves en cualquier teléfono."
                 : "Con esta contraseña entras desde cualquier teléfono.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.top, 8)
    }

    private var paso1: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 12) {
                CampoBT(
                    titulo: "Nombre", texto: $datos.nombre, contenido: .givenName, mayusculas: .words,
                    error: intentoPaso1 ? errores.nombre : nil
                )
                CampoBT(
                    titulo: "Apellido", texto: $datos.apellido, contenido: .familyName, mayusculas: .words,
                    error: intentoPaso1 ? errores.apellido : nil
                )
            }
            VStack(alignment: .leading, spacing: 4) {
                CampoBT(
                    titulo: "Correo", texto: $datos.correo, marcador: "tucorreo@ejemplo.com",
                    teclado: .emailAddress, contenido: .emailAddress, mayusculas: .never,
                    error: intentoPaso1 ? errores.correo : nil
                )
                Text("Ahí te llegan tus boletos y recibos.")
                    .font(Tipografia.texto(13)).foregroundStyle(piel.tintaSuave)
            }
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .bottom, spacing: 8) {
                    Text("+52")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tinta)
                        .frame(minHeight: 50)
                        .padding(.horizontal, 14)
                        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .accessibilityLabel("Lada de México, más cincuenta y dos")
                    CampoBT(
                        titulo: "Celular", texto: celularBinding, marcador: "222 123 4567",
                        teclado: .phonePad, contenido: .telephoneNumber, mayusculas: .never,
                        error: intentoPaso1 ? errores.celular : nil
                    )
                }
                Text("Para avisarte de cambios en tu evento.")
                    .font(Tipografia.texto(13)).foregroundStyle(piel.tintaSuave)
            }
        }
    }

    /// Escribe el celular con formato «222 123 4567» y sin pasar de 10 dígitos.
    private var celularBinding: Binding<String> {
        Binding(
            get: { datos.celular },
            set: { datos.celular = ValidadorRegistro.celularConFormato($0) }
        )
    }

    private var paso2: some View {
        VStack(alignment: .leading, spacing: 14) {
            CampoBT(
                titulo: "Contraseña", texto: $datos.contrasena, marcador: "8 caracteres o más",
                contenido: .newPassword, mayusculas: .never, segura: true
            )
            let largoBien = datos.contrasena.count >= ValidadorRegistro.contrasenaMinima
            Label {
                Text("8 caracteres o más").font(Tipografia.texto(14))
            } icon: {
                Image(systemName: largoBien ? "checkmark.circle.fill" : "circle")
            }
            .foregroundStyle(largoBien ? piel.exito : piel.tintaSuave)
            .accessibilityElement(children: .combine)

            Casilla(marcada: $datos.aceptaTerminos) {
                (Text("Acepto los ") + Text("términos").underline() + Text(" y el ") + Text("aviso de privacidad").underline() + Text("."))
            }
            HStack(spacing: 16) {
                BotonTexto(titulo: "Ver términos", color: Marca.doradoSuave, tamano: 14) { legal = .terminos }
                BotonTexto(titulo: "Ver aviso de privacidad", color: Marca.doradoSuave, tamano: 14) { legal = .privacidad }
            }
            Casilla(marcada: $datos.aceptaPreventas) {
                Text("Avísame de preventas de mis artistas.")
            }
        }
    }

    private var pie: some View {
        VStack(spacing: 8) {
            if paso == 1 {
                BotonPrincipal(titulo: "Continuar") {
                    intentoPaso1 = true
                    if paso1Valido {
                        paso = 2
                        modelo.error = nil
                    } else {
                        Haptica.aviso()
                    }
                }
            } else {
                BotonPrincipal(titulo: "Crear cuenta", cargando: modelo.ocupado) {
                    guard paso2Valido, !modelo.ocupado else { return }
                    let d = datos
                    Task { await modelo.registrar(sesion: sesion, datos: d) }
                }
                .disabled(!paso2Valido || modelo.ocupado)
            }
        }
        .padding(.horizontal, 28)
        .padding(.vertical, 16)
    }
}

/// Páginas legales que se abren dentro de la app.
enum PaginaLegal: String, Identifiable {
    case terminos, privacidad

    var id: String { rawValue }

    var url: URL {
        let base = Configuracion.webBase.absoluteString.trimmingSlash()
        let ruta = self == .terminos ? "terminos" : "privacidad"
        return URL(string: base + "/" + ruta) ?? Configuracion.webBase
    }
}

/// Casilla con texto, de al menos 52 pt de alto para que se pueda tocar con una mano.
struct Casilla<Etiqueta: View>: View {
    @Environment(\.piel) private var piel
    @Binding var marcada: Bool
    @ViewBuilder var etiqueta: () -> Etiqueta

    var body: some View {
        Button {
            marcada.toggle()
            Haptica.toque(.light)
        } label: {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: marcada ? "checkmark.square.fill" : "square")
                    .font(.system(size: 24))
                    .foregroundStyle(marcada ? Marca.dorado : piel.tintaSuave)
                etiqueta()
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(minHeight: 52)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(marcada ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }
}
