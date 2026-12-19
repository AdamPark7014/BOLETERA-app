import SwiftUI

/// Crear cuenta en dos pasos, como las boleteras grandes: primero quién eres y cómo te contactamos (correo y
/// celular), luego contraseña y aceptar términos. Sin cuenta no hay acceso.
///
/// Errores por campo: aparecen al salir del campo o al tocar «Continuar» / «Crear cuenta» (el de la contraseña, solo al
/// intentar crear la cuenta: antes la regla «8 caracteres o más» ya lo dice). Al fallar, el foco va al primer campo con error y
/// el marco lo desplaza a la vista. El botón nunca se apaga. El celular se escribe en bloques 3-3-4. Los términos y el aviso de
/// privacidad son enlaces dentro de la casilla.
@MainActor
struct CrearCuentaView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    @State private var modelo = AuthModelo()
    @State private var datos = DatosRegistro()
    @State private var paso = 1
    @State private var intentoPaso1 = false
    @State private var intentoPaso2 = false
    @State private var tocoNombre = false
    @State private var tocoApellido = false
    @State private var tocoCorreo = false
    @State private var tocoCelular = false
    @State private var legal: PaginaLegal?
    /// AUTH-R7-03: al fallar «Continuar» o «Crear cuenta», el marco lleva el primer error a la vista.
    @State private var peticion: AuthRonda8.PeticionDesplazo?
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
    /// Solo al intentar crear la cuenta: antes, la regla de abajo («8 caracteres o más») es la única indicación.
    private var errClave: String? {
        intentoPaso2 ? ValidadorRegistro.errorClaveNueva(datos.contrasena) : nil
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

    /// Los campos del paso 1 que faltan o están mal.
    private var camposConErrorPaso1: Set<AuthCampo> {
        var campos = Set<AuthCampo>()
        if ValidadorRegistro.errorTexto(datos.nombre, falta: "") != nil { campos.insert(.nombre) }
        if ValidadorRegistro.errorTexto(datos.apellido, falta: "") != nil { campos.insert(.apellido) }
        if ValidadorRegistro.errorCorreo(datos.correo) != nil { campos.insert(.correo) }
        if ValidadorRegistro.errorCelular(datos.celular) != nil { campos.insert(.celular) }
        return campos
    }

    /// El primer campo del paso 1 que falta, en el orden de la pantalla (a él va el foco al tocar «Continuar»).
    private var primerCampoInvalidoPaso1: AuthCampo? {
        AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenRegistroPaso1, conError: camposConErrorPaso1)
    }

    /// Lo que falla en el paso 2: la contraseña y/o la casilla de términos.
    private var camposConErrorPaso2: Set<AuthCampo> {
        var campos = Set<AuthCampo>()
        if ValidadorRegistro.errorClaveNueva(datos.contrasena) != nil { campos.insert(.contrasenaNueva) }
        if !datos.aceptaTerminos { campos.insert(.terminos) }
        return campos
    }

    var body: some View {
        // El acomodo lo decide `MarcoAcceso`: en teléfono «Continuar» / «Crear cuenta» quedan fijos abajo; acostado, el encabezado
        // (con Apple y Google) a un lado y los campos en dos columnas con el botón al otro, sin pie fijo; en iPad, una columna
        // de ancho fijo con el botón pegado bajo los campos.
        MarcoAcceso(
            peticion: peticion,
            marca: { (cabecera: CabeceraAuth) in encabezado(cabecera) },
            formulario: { formulario },
            acciones: { (parte: ParteAcciones) in pie(parte) }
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
                // AUTH-R6-05: «Atrás» y «Paso N de 2» no desaparecen ni con el teclado abierto (en la versión compacta la
                // flecha se quedaba sin texto y el paso se perdía).
                compacto: false,
                margen: 0
            )
            MensajeAcceso(
                cabecera: cabecera,
                intro: paso == 1
                    ? "Tus boletos quedan en tu perfil y los ves en cualquier teléfono."
                    : "Con esta contraseña entras desde cualquier teléfono.",
                error: modelo.error, aviso: modelo.aviso, altoMin: Esp.xxl
            )
            // Acostado, Apple y Google van aquí, bajo el título (solo en el paso 1): los campos caben sin desplazar.
            if paso == 1 {
                BloqueSocialAcceso(modelo: modelo, lateral: true)
            }
        }
    }

    @ViewBuilder private var formulario: some View {
        if paso == 1 {
            // Con Apple o Google la cuenta se crea con un toque; el formulario sigue debajo.
            VStack(alignment: .leading, spacing: Esp.m) {
                BloqueSocialAcceso(modelo: modelo, lateral: false)
                SegunForma { (forma: FormaAuth) in paso1(forma) }
            }
        } else {
            paso2
        }
    }

    /// Los cuatro campos del paso 1. De pie, en una columna (Nombre y Apellido juntos si caben); en un teléfono acostado,
    /// Nombre y Apellido en un renglón y el Correo y el Celular cada uno en el suyo, a todo el ancho de la columna: ningún
    /// texto escrito se corta (AUTH-R5-02).
    @ViewBuilder
    private func paso1(_ forma: FormaAuth) -> some View {
        if AuthDisposicion.camposEnDosColumnas(forma: forma) {
            VStack(alignment: .leading, spacing: Esp.m) {
                if AuthDisposicion.nombreYApellidoJuntos(forma: forma, letraGrande: Adaptable.esLetraGrande(tamanoLetra)) {
                    HStack(alignment: .top, spacing: Esp.m) {
                        campoNombre.frame(maxWidth: .infinity, alignment: .topLeading)
                        campoApellido.frame(maxWidth: .infinity, alignment: .topLeading)
                    }
                } else {
                    campoNombre
                    campoApellido
                }
                campoCorreo
                campoCelular
            }
        } else {
            VStack(alignment: .leading, spacing: Esp.m) {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: Esp.m) { campoNombre; campoApellido }
                    VStack(alignment: .leading, spacing: Esp.m) { campoNombre; campoApellido }
                }
                campoCorreo
                campoCelular
            }
        }
    }

    private var campoCorreo: some View {
        CampoAcceso(
            id: .correo, identificador: "auth-registro-correo", enfoque: $enfoque,
            titulo: "Correo", texto: $datos.correo, marcador: "tucorreo@ejemplo.com",
            teclado: .emailAddress, contenido: .emailAddress, mayusculas: .never,
            error: errCorreo, ayuda: "Ahí te llegan tus boletos y recibos.",
            siguiente: .celular,
            alPerderEnfoque: { if !datos.correo.isEmpty { tocoCorreo = true } }
        )
    }

    private var campoCelular: some View {
        CampoAcceso(
            id: .celular, identificador: "auth-registro-celular", enfoque: $enfoque,
            titulo: "Celular", texto: $datos.celular, marcador: "222 123 4567",
            teclado: .numberPad, contenido: .telephoneNumber, mayusculas: .never,
            error: errCelular, ayuda: "Para avisarte de cambios en tu evento.", prefijo: "+52",
            // Mientras se escribe solo dígitos (no se reacomoda en vivo: AUTH-R4-01); «222 123 4567» al salir del campo.
            formato: { (texto: String) -> String in ValidadorRegistro.celularMientrasSeEscribe(texto) },
            formatoAlSalir: { (texto: String) -> String in ValidadorRegistro.celularAlSalir(texto) },
            alPerderEnfoque: { if !datos.celular.isEmpty { tocoCelular = true } }
        )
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

    /// Una sola indicación de «8 caracteres o más» (AUTH-R3-07): la regla con su círculo, que se llena al cumplirla. El
    /// placeholder no repite el número y, si se intenta crear la cuenta sin cumplirla, el error del campo ocupa el lugar de la
    /// regla. Las casillas van al mismo margen que el círculo de la regla.
    private var paso2: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            CampoAcceso(
                id: .contrasenaNueva, identificador: "auth-registro-contrasena", enfoque: $enfoque,
                titulo: "Contraseña", texto: $datos.contrasena, marcador: "Crea una contraseña",
                contenido: .newPassword, mayusculas: .never, error: errClave, segura: true
            )
            VStack(alignment: .leading, spacing: 0) {
                if errClave == nil {
                    reglaDeLargo.padding(.bottom, Esp.s)
                }
                CasillaAcceso(
                    marcada: $datos.aceptaTerminos,
                    texto: textoTerminos,
                    etiquetaAccesible: "Acepto los términos y el aviso de privacidad",
                    error: errTerminos,
                    alAbrirEnlace: { (url: URL) in legal = PaginaLegal.de(url) }
                )
                // Destino del desplazamiento cuando su error es el primero que hay que ver (AUTH-R7-03).
                .id(AuthCampo.terminos)
                // Opcional y así lo dice (AUTH-R3-07): no hace falta marcarla para crear la cuenta.
                CasillaAcceso(
                    marcada: $datos.aceptaPreventas,
                    texto: AttributedString("Avísame de preventas de mis artistas (opcional)."),
                    etiquetaAccesible: "Avísame de preventas de mis artistas, opcional"
                )
            }
        }
    }

    /// «8 caracteres o más» con un círculo que se llena al cumplirla.
    private var reglaDeLargo: some View {
        let largoBien: Bool = datos.contrasena.count >= ValidadorRegistro.contrasenaMinima
        return HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
            Image(systemName: largoBien ? "checkmark.circle.fill" : "circle")
                .font(.system(size: AuthRonda8.ladoIconoErrorBase))
                .accessibilityHidden(true)
            Text("8 caracteres o más")
                .font(Tipo.secundario)
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(largoBien ? piel.exito : piel.tintaSuave)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(largoBien ? "8 caracteres o más, cumplido" : "8 caracteres o más")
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

    /// El botón principal del paso: en teléfono de pie va fijo abajo; acostado o en iPad, en línea al final de los campos.
    /// Esta pantalla no tiene enlace de alta: si el marco pide solo el enlace, no dibuja nada.
    @ViewBuilder
    private func pie(_ parte: ParteAcciones) -> some View {
        if parte != .enlace {
            botonPrincipal
        }
    }

    private var botonPrincipal: some View {
        VStack(spacing: Esp.s) {
            if paso == 1 {
                BotonBT(titulo: "Continuar") {
                    intentoPaso1 = true
                    if paso1Valido {
                        paso = 2
                        modelo.error = nil
                    } else {
                        // El foco va al primer campo que falta: el marco lo desplaza a la vista (AUTH-R3-01 y -02) y, además,
                        // se pide el desplazamiento aunque el foco ya estuviera ahí (AUTH-R7-03).
                        let primero: AuthCampo? = primerCampoInvalidoPaso1
                        if let primero { enfoque = primero }
                        peticion = AuthRonda8.siguientePeticion(campo: primero, anterior: peticion)
                        Haptica.aviso()
                    }
                }
                .accessibilityIdentifier("auth-registro-continuar")
            } else {
                BotonBT(titulo: "Crear cuenta", cargando: modelo.ocupado) {
                    intentoPaso2 = true
                    guard paso2Valido, !modelo.ocupado else {
                        // El foco solo puede ir a un campo de texto (la contraseña); si lo que falta es la casilla de términos,
                        // el marco la lleva a la vista y se lee su error (AUTH-R7-03).
                        let primero: AuthCampo? = AuthRonda8.primerCampoConError(
                            enOrden: AuthRonda8.ordenRegistroPaso2, conError: camposConErrorPaso2)
                        if primero == AuthCampo.contrasenaNueva { enfoque = AuthCampo.contrasenaNueva }
                        peticion = AuthRonda8.siguientePeticion(campo: primero, anterior: peticion)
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
