import SwiftUI

/// Crear cuenta en un solo paso y sin contraseña (Adam, 20-12-2026): nombre completo y correo, aceptar los términos, y el
/// código de 6 dígitos que llega al correo abre la cuenta (`CodigoView`). El celular se pide al primer pago, no aquí.
///
/// Errores por campo: aparecen al salir del campo o al tocar «Crear cuenta». Al fallar, el foco va al primer campo con error y
/// el marco lo desplaza a la vista. El botón nunca se apaga. Los términos y el aviso de privacidad son enlaces dentro de la
/// casilla. Si el correo ya tiene cuenta, el servidor responde igual y manda el código a esa cuenta: se entra, no se duplica.
@MainActor
struct CrearCuentaView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    /// Salió el código: la pantalla del código va encima (la apila `AuthFlujoView`).
    let alCodigo: (CodigoModelo) -> Void

    @State private var modelo = AuthModelo()
    @State private var nombre = ""
    @State private var correo = ""
    @State private var aceptaTerminos = false
    @State private var intento = false
    @State private var tocoNombre = false
    @State private var tocoCorreo = false
    @State private var legal: PaginaLegal?
    /// AUTH-R7-03: al fallar «Crear cuenta», el marco lleva el primer error a la vista.
    @State private var peticion: AuthRonda8.PeticionDesplazo?
    @FocusState private var enfoque: AuthCampo?

    private var errNombre: String? {
        (intento || tocoNombre) ? ReglasAlta.errorNombre(nombre) : nil
    }
    private var errCorreo: String? {
        (intento || tocoCorreo) ? ReglasAlta.errorCorreo(correo) : nil
    }
    private var errTerminos: String? {
        intento && !aceptaTerminos ? ReglasAlta.errorTerminos : nil
    }

    /// Lo que falta o está mal, para llevar el foco al primero en el orden de la pantalla.
    private var camposConError: Set<AuthCampo> {
        var campos = Set<AuthCampo>()
        if ReglasAlta.errorNombre(nombre) != nil { campos.insert(.nombre) }
        if ReglasAlta.errorCorreo(correo) != nil { campos.insert(.correo) }
        if !aceptaTerminos { campos.insert(.terminos) }
        return campos
    }

    var body: some View {
        // El acomodo lo decide `MarcoAcceso`: en teléfono «Crear cuenta» queda fijo abajo; acostado, el encabezado (con Apple y
        // Google) a un lado y los campos al otro; en iPad, una columna de ancho fijo con el botón pegado bajo los campos.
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
        .onChange(of: nombre) { _, _ in if modelo.error != nil { modelo.error = nil } }
        .onChange(of: correo) { _, _ in if modelo.error != nil { modelo.error = nil } }
    }

    // MARK: Partes

    /// Volver, título y el mensaje. Con el teclado abierto en un teléfono queda en un renglón.
    private func encabezado(_ cabecera: CabeceraAuth) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            TopBarBT(
                titulo: "Crea tu cuenta",
                alAtras: { cerrar() },
                compacto: false,
                margen: 0
            )
            MensajeAcceso(
                cabecera: cabecera,
                intro: "Solo tu nombre y tu correo. Te mandamos un código para confirmarlo.",
                error: modelo.error, aviso: modelo.aviso, altoMin: Esp.xxl
            )
            // Acostado, Apple y Google van aquí, bajo el título: los campos caben sin desplazar.
            BloqueSocialAcceso(modelo: modelo, lateral: true)
        }
    }

    private var formulario: some View {
        // Con Apple o Google la cuenta se crea con un toque; el formulario sigue debajo.
        VStack(alignment: .leading, spacing: Esp.m) {
            BloqueSocialAcceso(modelo: modelo, lateral: false)
            CampoAcceso(
                id: .nombre, identificador: "auth-registro-nombre", enfoque: $enfoque,
                titulo: "Nombre completo", texto: $nombre, marcador: "Tu nombre y apellido",
                contenido: .name, mayusculas: .words,
                error: errNombre, siguiente: .correo,
                alPerderEnfoque: { if !nombre.isEmpty { tocoNombre = true } }
            )
            CampoAcceso(
                id: .correo, identificador: "auth-registro-correo", enfoque: $enfoque,
                titulo: "Correo", texto: $correo, marcador: "tucorreo@ejemplo.com",
                teclado: .emailAddress, contenido: .emailAddress, mayusculas: .never,
                error: errCorreo, ayuda: "Ahí te llega el código, tus boletos y tus recibos.",
                alPerderEnfoque: { if !correo.isEmpty { tocoCorreo = true } },
                alAceptar: { crear() }
            )
            CasillaAcceso(
                marcada: $aceptaTerminos,
                texto: textoTerminos,
                etiquetaAccesible: "Acepto los términos y el aviso de privacidad",
                error: errTerminos,
                alAbrirEnlace: { (url: URL) in legal = PaginaLegal.de(url) }
            )
            // Destino del desplazamiento cuando su error es el primero que hay que ver (AUTH-R7-03).
            .id(AuthCampo.terminos)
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

    /// El botón principal: en teléfono de pie va fijo abajo; acostado o en iPad, en línea al final de los campos. Esta pantalla
    /// no tiene enlace de alta: si el marco pide solo el enlace, no dibuja nada.
    @ViewBuilder
    private func pie(_ parte: ParteAcciones) -> some View {
        if parte != .enlace {
            BotonBT(titulo: "Crear cuenta", cargando: modelo.ocupado, accion: crear)
                .accessibilityIdentifier("auth-registro-crear")
        }
    }

    // MARK: Acción

    private func crear() {
        intento = true
        guard camposConError.isEmpty, !modelo.ocupado else {
            guard !modelo.ocupado else { return }
            // El foco solo puede ir a un campo de texto; si lo que falta es la casilla de términos, el marco la lleva a la vista
            // y se lee su error (AUTH-R7-03).
            let primero: AuthCampo? = AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenAlta, conError: camposConError)
            if primero == AuthCampo.nombre || primero == AuthCampo.correo { enfoque = primero }
            peticion = AuthRonda8.siguientePeticion(campo: primero, anterior: peticion)
            Haptica.aviso()
            return
        }
        let n = nombre
        let c = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            if let vigencia = await modelo.registrarSinClave(sesion: sesion, nombre: n, correo: c) {
                alCodigo(CodigoModelo(correo: c, deAlta: true, vigenciaSegundos: vigencia))
            }
        }
    }
}
