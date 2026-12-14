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
    @FocusState private var enfoque: AuthCampo?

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
        // El acomodo lo decide `MarcoAcceso`: en teléfono «Continuar» / «Crear cuenta» quedan fijos abajo; acostado, el encabezado
        // a un lado y los campos al otro; en iPad, una columna de ancho fijo con el botón pegado bajo los campos.
        MarcoAcceso(
            marca: { (cabecera: CabeceraAuth) in encabezado(cabecera) },
            formulario: { formulario },
            acciones: { (_: Bool) in pie }
        )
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

    /// Volver, título y «Paso N de 2» y el mensaje. Con el teclado abierto en un teléfono queda en un renglón.
    private func encabezado(_ cabecera: CabeceraAuth) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            TopBarBT(
                titulo: paso == 1 ? "Crea tu cuenta" : "Protege tu cuenta",
                subtitulo: "Paso \(paso) de 2",
                alAtras: atras,
                compacto: cabecera == .minima,
                margen: 0
            )
            MensajeAcceso(
                cabecera: cabecera,
                intro: paso == 1
                    ? "Tus boletos quedan en tu perfil y los ves en cualquier teléfono."
                    : "Con esta contraseña entras desde cualquier teléfono.",
                error: modelo.error, aviso: modelo.aviso, altoMin: Esp.xxl
            )
        }
    }

    @ViewBuilder private var formulario: some View {
        if paso == 1 {
            // Con Apple o Google la cuenta se crea con un toque; el formulario sigue debajo.
            VStack(alignment: .leading, spacing: Esp.m) {
                BloqueSocialView(modelo: modelo)
                paso1
            }
        } else {
            paso2
        }
    }

    private var paso1: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: Esp.m) { campoNombre; campoApellido }
                VStack(alignment: .leading, spacing: Esp.m) { campoNombre; campoApellido }
            }
            CampoAcceso(
                id: .correo, identificador: "auth-registro-correo", enfoque: $enfoque,
                titulo: "Correo", texto: $datos.correo, marcador: "tucorreo@ejemplo.com",
                teclado: .emailAddress, contenido: .emailAddress, mayusculas: .never,
                error: errCorreo, ayuda: "Ahí te llegan tus boletos y recibos.",
                siguiente: .celular,
                alPerderEnfoque: { if !datos.correo.isEmpty { tocoCorreo = true } }
            )
            CampoAcceso(
                id: .celular, identificador: "auth-registro-celular", enfoque: $enfoque,
                titulo: "Celular", texto: $datos.celular, marcador: "222 123 4567",
                teclado: .numberPad, contenido: .telephoneNumber, mayusculas: .never,
                error: errCelular, ayuda: "Para avisarte de cambios en tu evento.", prefijo: "+52",
                formato: { ValidadorRegistro.celularConFormato($0) },
                alPerderEnfoque: { if !datos.celular.isEmpty { tocoCelular = true } }
            )
        }
    }

    private var campoNombre: some View {
        CampoAcceso(
            id: .nombre, identificador: "auth-registro-nombre", enfoque: $enfoque,
            titulo: "Nombre", texto: $datos.nombre, marcador: "Tu nombre",
            contenido: .givenName, mayusculas: .words,
            error: errNombre, siguiente: .apellido,
            alPerderEnfoque: { if !datos.nombre.isEmpty { tocoNombre = true } }
        )
    }

    private var campoApellido: some View {
        CampoAcceso(
            id: .apellido, identificador: "auth-registro-apellido", enfoque: $enfoque,
            titulo: "Apellido", texto: $datos.apellido, marcador: "Tu apellido",
            contenido: .familyName, mayusculas: .words,
            error: errApellido, siguiente: .correo,
            alPerderEnfoque: { if !datos.apellido.isEmpty { tocoApellido = true } }
        )
    }

    private var paso2: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            CampoAcceso(
                id: .contrasenaNueva, identificador: "auth-registro-contrasena", enfoque: $enfoque,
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

    /// El botón principal del paso: en teléfono va fijo abajo; en iPad, pegado bajo los campos.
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
                .accessibilityIdentifier("auth-registro-continuar")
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
                .accessibilityIdentifier("auth-registro-crear")
            }
        }
    }
}
