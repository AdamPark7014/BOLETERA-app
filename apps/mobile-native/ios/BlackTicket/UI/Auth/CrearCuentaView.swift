import SwiftUI

/// Crear cuenta en dos pasos, como las boleteras grandes: primero quién eres y cómo te contactamos (correo y
/// celular), luego contraseña y aceptar términos. Sin cuenta no hay acceso.
///
/// Errores por campo: aparecen al salir del campo o al tocar «Continuar» / «Crear cuenta». El botón nunca se apaga.
/// El celular se escribe en bloques 3-3-4. Los términos y el aviso de privacidad son enlaces dentro de la casilla.
@MainActor
struct CrearCuentaView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    @State private var modelo = AuthModelo()
    @State private var datos = DatosRegistro()
    @State private var paso = 1
    @State private var intentoPaso1 = false
    @State private var intentoPaso2 = false
    @State private var tocoNombre = false
    @State private var tocoApellido = false
    @State private var tocoCorreo = false
    @State private var tocoCelular = false
    @State private var tocoClave = false
    @State private var legal: PaginaLegal?

    private var errNombre: String? {
        (intentoPaso1 || tocoNombre) ? ValidadorRegistro.errorTexto(datos.nombre, falta: "Escribe tu nombre.") : nil
    }
    private var errApellido: String? {
        (intentoPaso1 || tocoApellido) ? ValidadorRegistro.errorTexto(datos.apellido, falta: "Escribe tu apellido.") : nil
    }
    private var errCorreo: String? {
        (intentoPaso1 || tocoCorreo) ? ValidadorRegistro.errorCorreo(datos.correo) : nil
    }
    private var errCelular: String? {
        (intentoPaso1 || tocoCelular) ? ValidadorRegistro.errorCelular(datos.celular) : nil
    }
    private var errClave: String? {
        (intentoPaso2 || tocoClave) ? ValidadorRegistro.errorClaveNueva(datos.contrasena) : nil
    }
    private var errTerminos: String? {
        intentoPaso2 && !datos.aceptaTerminos ? "Acepta los términos para crear tu cuenta." : nil
    }

    private var paso1Valido: Bool {
        ValidadorRegistro.errorTexto(datos.nombre, falta: "") == nil
            && ValidadorRegistro.errorTexto(datos.apellido, falta: "") == nil
            && ValidadorRegistro.errorCorreo(datos.correo) == nil
            && ValidadorRegistro.errorCelular(datos.celular) == nil
    }

    private var paso2Valido: Bool {
        ValidadorRegistro.errorClaveNueva(datos.contrasena) == nil && datos.aceptaTerminos
    }

    var body: some View {
        ZStack {
            FondoAcceso()
            VStack(spacing: 0) {
                TopBarBT(
                    titulo: paso == 1 ? "Crea tu cuenta" : "Protege tu cuenta",
                    subtitulo: "Paso \(paso) de 2",
                    alAtras: atras,
                    margen: Esp.margenForma
                )
                ScrollView {
                    VStack(alignment: .leading, spacing: Esp.m) {
                        ZonaMensaje(
                            intro: paso == 1
                                ? "Tus boletos quedan en tu perfil y los ves en cualquier teléfono."
                                : "Con esta contraseña entras desde cualquier teléfono.",
                            error: modelo.error, aviso: modelo.aviso, altoMin: Esp.xxl
                        )
                        if paso == 1 {
                            // Con Apple o Google la cuenta se crea con un toque; el formulario sigue debajo.
                            BloqueSocialView(modelo: modelo)
                            paso1
                        } else {
                            paso2
                        }
                    }
                    .padding(.horizontal, Esp.margenForma)
                    .padding(.top, Esp.s)
                    .padding(.bottom, Esp.m)
                }
                .scrollDismissesKeyboard(.interactively)
                pie
            }
            // Un formulario no se estira en iPad ni en un iPhone acostado: tope de ancho y centrado.
            .contenidoCentrado(maximo: Adaptable.anchoForma)
        }
        .navigationBarBackButtonHidden(true)
        .toolbar(.hidden, for: .navigationBar)
        .sheet(item: $legal) { pagina in
            VistaSafari(url: pagina.url).ignoresSafeArea()
        }
        .onChange(of: datos) { _, _ in
            if modelo.error != nil { modelo.error = nil }
        }
    }

    // MARK: Partes

    private func atras() {
        if paso == 2 {
            paso = 1
            modelo.error = nil
        } else {
            cerrar()
        }
    }

    private var paso1: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: Esp.m) { campoNombre; campoApellido }
                VStack(alignment: .leading, spacing: Esp.m) { campoNombre; campoApellido }
            }
            CampoBT(
                titulo: "Correo", texto: $datos.correo, marcador: "tucorreo@ejemplo.com",
                teclado: .emailAddress, contenido: .emailAddress, mayusculas: .never,
                error: errCorreo, ayuda: "Ahí te llegan tus boletos y recibos.",
                alPerderEnfoque: { if !datos.correo.isEmpty { tocoCorreo = true } }
            )
            CampoBT(
                titulo: "Celular", texto: $datos.celular, marcador: "222 123 4567",
                teclado: .numberPad, contenido: .telephoneNumber, mayusculas: .never,
                error: errCelular, ayuda: "Para avisarte de cambios en tu evento.", prefijo: "+52",
                formato: { ValidadorRegistro.celularConFormato($0) },
                alPerderEnfoque: { if !datos.celular.isEmpty { tocoCelular = true } }
            )
        }
    }

    private var campoNombre: some View {
        CampoBT(
            titulo: "Nombre", texto: $datos.nombre, contenido: .givenName, mayusculas: .words,
            error: errNombre, alPerderEnfoque: { if !datos.nombre.isEmpty { tocoNombre = true } }
        )
    }

    private var campoApellido: some View {
        CampoBT(
            titulo: "Apellido", texto: $datos.apellido, contenido: .familyName, mayusculas: .words,
            error: errApellido, alPerderEnfoque: { if !datos.apellido.isEmpty { tocoApellido = true } }
        )
    }

    private var paso2: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            CampoBT(
                titulo: "Contraseña", texto: $datos.contrasena, marcador: "8 caracteres o más",
                contenido: .newPassword, mayusculas: .never, error: errClave, segura: true,
                alPerderEnfoque: { if !datos.contrasena.isEmpty { tocoClave = true } }
            )
            let largoBien = datos.contrasena.count >= ValidadorRegistro.contrasenaMinima
            Label {
                Text("8 caracteres o más").font(Tipo.secundario)
            } icon: {
                Image(systemName: largoBien ? "checkmark.circle.fill" : "circle")
            }
            .foregroundStyle(largoBien ? piel.exito : piel.tintaSuave)
            .accessibilityElement(children: .combine)

            CasillaBT(
                marcada: $datos.aceptaTerminos,
                texto: textoTerminos,
                etiquetaAccesible: "Acepto los términos y el aviso de privacidad",
                error: errTerminos,
                alAbrirEnlace: { url in legal = PaginaLegal.de(url) }
            )
            CasillaBT(marcada: $datos.aceptaPreventas, "Avísame de preventas de mis artistas.")
        }
    }

    /// «Acepto los términos y el aviso de privacidad.» con los dos enlaces subrayados.
    private var textoTerminos: AttributedString {
        var texto = AttributedString("Acepto los ")
        var terminos = AttributedString("términos")
        terminos.link = Legal.terminos
        terminos.underlineStyle = .single
        var y = AttributedString(" y el ")
        var privacidad = AttributedString("aviso de privacidad")
        privacidad.link = Legal.privacidad
        privacidad.underlineStyle = .single
        y.link = nil
        texto.append(terminos)
        texto.append(y)
        texto.append(privacidad)
        texto.append(AttributedString("."))
        return texto
    }

    private var pie: some View {
        VStack(spacing: Esp.s) {
            if paso == 1 {
                BotonBT(titulo: "Continuar") {
                    intentoPaso1 = true
                    if paso1Valido {
                        paso = 2
                        modelo.error = nil
                    } else {
                        Haptica.aviso()
                    }
                }
            } else {
                BotonBT(titulo: "Crear cuenta", cargando: modelo.ocupado) {
                    intentoPaso2 = true
                    guard paso2Valido, !modelo.ocupado else {
                        Haptica.aviso()
                        return
                    }
                    let d = datos
                    Task { await modelo.registrar(sesion: sesion, datos: d) }
                }
            }
        }
        .padding(.horizontal, Esp.margenForma)
        .padding(.vertical, Esp.m)
    }
}
