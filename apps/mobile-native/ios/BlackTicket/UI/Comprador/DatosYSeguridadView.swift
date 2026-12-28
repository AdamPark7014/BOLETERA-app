import SwiftUI

/// «Datos y seguridad» (Perfil, lámina 151): corregir el nombre y el celular (`PATCH auth/me`), cambiar o crear la contraseña
/// (hoja, lámina 152; `POST auth/me/password`) y salir de todos los aparatos (`POST auth/sessions/revoke-all`). Gemelo de
/// `ui/v4/V4DatosYSeguridad.kt` (Android). El correo no se edita aquí (es la llave de la cuenta): se enseña y, para cambiarlo,
/// se escribe a soporte.
///
/// No lleva su propio `NavigationStack`: la empuja el Perfil.
@MainActor
struct DatosYSeguridadView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.openURL) private var abrirURL
    @Environment(SessionStore.self) private var sesion

    @State private var nombre = ""
    @State private var celular = ""
    @State private var errorNombre: String?
    @State private var errorCelular: String?
    @State private var errorDeGuardado: String?
    @State private var guardando = false
    @State private var aviso: String?
    @State private var verContrasena = false
    @State private var confirmandoSalida = false
    @State private var saliendo = false
    @State private var errorAlSalir: String?

    private var nombreGuardado: String { sesion.usuario?.nombreCompleto ?? "" }
    private var celularGuardado: String { ValidadorRegistro.celularDiezDigitos(sesion.usuario?.phone ?? "") ?? "" }

    private var hayCambios: Bool {
        ReglasDeCuenta.nombreLimpio(nombre) != ReglasDeCuenta.nombreLimpio(nombreGuardado) || celular != celularGuardado
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                V4CuentaEncabezado(titulo: "Datos y seguridad") { cerrar() }
                if let aviso { V4CuentaAviso(texto: aviso, error: false) }
                V4CuentaSeccion(titulo: "Tus datos").padding(.top, V4Espacio.s2)
                datos
                V4CuentaSeccion(titulo: "Seguridad").padding(.top, V4Espacio.s3)
                seguridad
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s6)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { barraDeGuardar }
        .paginaDeCuentaV4("equipo")
        .onAppear { rellenarSiHaceFalta() }
        // La cuenta puede llegar después (recién leída): se rellena sin pisar lo que ya se escribió.
        .onChange(of: sesion.usuario) { _, _ in rellenarSiHaceFalta() }
        .sheet(isPresented: $verContrasena) {
            ContrasenaHoja { texto in
                verContrasena = false
                aviso = texto
            }
        }
        .hojaConfirmacion(
            $confirmandoSalida,
            titulo: "¿Cerrar sesión en todos lados?",
            mensaje: "Saldrás de este \(TextosSalida.aparatoActual()) y de cualquier otro aparato o navegador donde hayas entrado. Tus boletos no se pierden: al volver a entrar los ves igual.",
            textoAccion: "Cerrar en todos lados",
            peligro: true
        ) {
            Task { await salirDeTodos() }
        }
    }

    // MARK: Tus datos

    private var datos: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            V4CuentaCampo(
                titulo: "Nombre completo",
                texto: Binding(get: { nombre }, set: { nombre = String($0.prefix(160)); errorNombre = nil; aviso = nil }),
                contenido: .name, mayusculas: .words, error: errorNombre
            )
            correo
            V4CuentaCampo(
                titulo: "Celular (+52, 10 dígitos)",
                texto: Binding(
                    get: { celular },
                    set: { celular = ValidadorRegistro.celularMientrasSeEscribe($0); errorCelular = nil; aviso = nil }
                ),
                marcador: "222 123 4567", teclado: .phonePad, contenido: .telephoneNumber, corregir: false,
                error: errorCelular, ayuda: "Lo usamos solo para avisarte de tus boletos.",
                alMostrar: { ValidadorRegistro.celularAlSalir($0) }
            )
            if let errorDeGuardado { V4CuentaAviso(texto: errorDeGuardado) }
        }
    }

    private var correo: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
        let direccion: String = sesion.usuario?.email ?? ""
        return VStack(alignment: .leading, spacing: 6) {
            Text("Correo")
                .font(V4CuentaLetra.etiquetaDeCampo)
                .foregroundStyle(c.tx2)
                .accessibilityHidden(true)
            HStack(spacing: V4Espacio.s2) {
                Text(CorreoPerfilR8.paraMostrar(direccion))
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                V4Glifo("lock-simple", .relleno, tam: 18).foregroundStyle(c.tx3)
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s2)
            .frame(minHeight: 52)
            .background(c.bg2, in: forma)
            .overlay(forma.strokeBorder(c.line2, lineWidth: 1))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Correo: \(direccion). No se cambia aquí.")
            Button {
                escribirASoporte()
            } label: {
                Text("Para cambiar tu correo, escríbenos.")
                    .font(V4CuentaLetra.filaDetalle)
                    .underline()
                    .foregroundStyle(c.tx3)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, minHeight: V4Espacio.toqueMinimo, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Abre un correo para \(Soporte.email)")
        }
    }

    private var barraDeGuardar: some View {
        V4Boton(titulo: "Guardar cambios", cargando: guardando) { Task { await guardar() } }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s3)
            .padding(.bottom, V4Espacio.s2)
            .compradorAnchoLegible(Adaptable.anchoForma)
            .frame(maxWidth: .infinity)
            .v4PieFundido()
    }

    // MARK: Seguridad

    private var seguridad: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4Tarjeta(relleno: 0) {
                VStack(spacing: 0) {
                    FilaDeSeguridad(glifo: "lock", titulo: "Contraseña", detalle: "Cambiarla o crear una", modulo: "seguridad") {
                        aviso = nil
                        verContrasena = true
                    }
                    Rectangle().fill(piel.v4.line).frame(height: 1)
                    FilaDeSeguridad(
                        glifo: "sign-out", titulo: "Cerrar sesión en todos lados",
                        detalle: "Sales de este \(TextosSalida.aparatoActual()) y de cualquier otro aparato",
                        peligro: true, cargando: saliendo
                    ) {
                        errorAlSalir = nil
                        confirmandoSalida = true
                    }
                }
            }
            if let errorAlSalir { V4CuentaAviso(texto: errorAlSalir) }
        }
    }

    // MARK: Acciones

    private func rellenarSiHaceFalta() {
        if nombre.isEmpty && !nombreGuardado.isEmpty { nombre = nombreGuardado }
        if celular.isEmpty && !celularGuardado.isEmpty { celular = celularGuardado }
    }

    private func escribirASoporte() {
        let correo: String = sesion.usuario?.email ?? ""
        let cuerpo: String = "Hola, quiero cambiar el correo de mi cuenta de Black Ticket (\(correo)).\n\nMi correo nuevo es: "
        if let url = Soporte.urlCorreo(para: Soporte.email, asunto: "Cambiar el correo de mi cuenta", cuerpo: cuerpo) {
            abrirURL(url)
        }
    }

    private func guardar() async {
        guard !guardando else { return }
        errorDeGuardado = nil
        aviso = nil
        if let problema = ReglasDeCuenta.validarPerfil(nombreCompleto: nombre, celular: celular) {
            switch problema.campo {
            case .nombre: errorNombre = problema.mensaje
            case .celular: errorCelular = problema.mensaje
            }
            Haptica.aviso()
            return
        }
        guard hayCambios else {
            aviso = "Tus datos ya están al día."
            return
        }
        guardando = true
        defer { guardando = false }
        do {
            if let nuevo = try await sesion.cuenta.guardarPerfil(nombreCompleto: nombre, celular: celular) {
                sesion.aplicarCuenta(nuevo)
                nombre = nuevo.nombreCompleto ?? nombre
                celular = ValidadorRegistro.celularDiezDigitos(nuevo.phone ?? "") ?? ""
            }
            Haptica.exito()
            aviso = "Guardamos tus datos."
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            errorDeGuardado = mensajeDe(error)
        }
    }

    private func salirDeTodos() async {
        guard !saliendo else { return }
        saliendo = true
        errorAlSalir = nil
        defer { saliendo = false }
        do {
            try await sesion.cuenta.cerrarSesionEnTodosLados()
            sesion.cerrarSesion()
        } catch {
            if esCancelacion(error) { return }
            errorAlSalir = mensajeDe(error)
        }
    }
}

/// Una fila de «Seguridad»: el icono en su cuadro, título, frase y la flecha.
private struct FilaDeSeguridad: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let titulo: String
    let detalle: String
    var peligro: Bool = false
    var cargando: Bool = false
    /// Clave del ícono 3D; sin ella, el glifo en su cuadro.
    var modulo: String? = nil
    let alTocar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button(action: alTocar) {
            HStack(spacing: V4Espacio.s3) {
                if let modulo {
                    V4IconoModulo(modulo, lado: 40)
                } else {
                    ZStack {
                        RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous).fill(peligro ? c.badBg : c.bg2)
                        V4Glifo(glifo, .relleno, tam: 20).foregroundStyle(peligro ? c.bad : c.tx)
                    }
                    .frame(width: 40, height: 40)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(peligro ? c.bad : c.tx)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(detalle)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if cargando {
                    ProgressView()
                } else {
                    V4Glifo("caret-right", .negrita, tam: 16).foregroundStyle(c.tx3)
                }
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minHeight: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .disabled(cargando)
    }
}

/// «Cambiar contraseña» y «Crear una contraseña» (cuentas que entran con código o con Google o Apple): con la actual, o con el
/// código de 6 dígitos que llega al correo. El servidor cierra las demás sesiones y devuelve una nueva para este teléfono.
@MainActor
private struct ContrasenaHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    let alCambiar: (String) -> Void

    @State private var conCodigo = false
    @State private var actual = ""
    @State private var nueva = ""
    @State private var repetida = ""
    @State private var codigo = ""
    @State private var codigoPedido = false
    @State private var pidiendoCodigo = false
    @State private var enviando = false
    @State private var error: String?

    private var correo: String? { sesion.usuario?.email }

    private var titulo: String { conCodigo ? "Crear una contraseña" : "Cambiar contraseña" }

    private var explicacion: String {
        conCodigo
            ? "Te mandamos un código de 6 dígitos a \(correo ?? "tu correo"). Con él creas tu contraseña."
            : "Al cambiarla cerramos tu sesión en los demás aparatos, y este \(TextosSalida.aparatoActual()) sigue entrando."
    }

    private var textoDelBoton: String {
        if conCodigo { return codigoPedido ? "Crear contraseña" : "Mandarme el código" }
        return "Cambiar contraseña"
    }

    var body: some View {
        let c: V4Colores = piel.v4
        V4CuentaHoja {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                Text(titulo)
                    .font(V4CuentaLetra.tituloDeHoja)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(explicacion)
                    .font(V4CuentaLetra.renglon)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
                campos
                if let error { V4CuentaAviso(texto: error) }
                botones
            }
        }
        .interactiveDismissDisabled(enviando)
    }

    @ViewBuilder
    private var campos: some View {
        if !conCodigo {
            V4CuentaCampo(
                titulo: "Contraseña actual",
                texto: Binding(get: { actual }, set: { actual = String($0.prefix(128)); error = nil }),
                contenido: .password, segura: true
            )
        } else if codigoPedido {
            V4CuentaCampo(
                titulo: "Código de 6 dígitos",
                texto: Binding(get: { codigo }, set: { codigo = BajaLogica.codigoLimpio($0); error = nil }),
                marcador: "123456", teclado: .numberPad, contenido: .oneTimeCode, mayusculas: .never, corregir: false
            )
        }
        if !conCodigo || codigoPedido {
            V4CuentaCampo(
                titulo: "Contraseña nueva (8 o más)",
                texto: Binding(get: { nueva }, set: { nueva = String($0.prefix(128)); error = nil }),
                contenido: .newPassword,
                ayuda: "Usa 8 caracteres o más. Una frase larga es más segura que una palabra.",
                segura: true
            )
            V4CuentaCampo(
                titulo: "Repite la contraseña nueva",
                texto: Binding(get: { repetida }, set: { repetida = String($0.prefix(128)); error = nil }),
                contenido: .newPassword, segura: true
            )
        }
    }

    private var botones: some View {
        VStack(spacing: V4Espacio.s2) {
            V4Boton(titulo: textoDelBoton, cargando: enviando || pidiendoCodigo) { Task { await enviar() } }
            if correo != nil {
                V4Boton(
                    titulo: conCodigo ? "Mejor uso mi contraseña actual" : "No tengo contraseña (entro con código)",
                    estilo: .texto, alto: V4Espacio.toque
                ) {
                    conCodigo.toggle()
                    error = nil
                }
                .disabled(enviando)
                if conCodigo && codigoPedido {
                    V4Boton(titulo: "Mandar otro código", estilo: .texto, alto: V4Espacio.toque) {
                        Task { await pedirCodigo() }
                    }
                    .disabled(enviando || pidiendoCodigo)
                }
            }
            V4Boton(titulo: "Cancelar", estilo: .texto, alto: V4Espacio.toque) { cerrar() }
                .disabled(enviando)
        }
    }

    private func pedirCodigo() async {
        guard let correo, !pidiendoCodigo else { return }
        pidiendoCodigo = true
        error = nil
        defer { pidiendoCodigo = false }
        do {
            try await sesion.cuenta.pedirCodigoParaContrasena(correo: correo)
            codigoPedido = true
        } catch {
            if esCancelacion(error) { return }
            self.error = mensajeDe(error)
        }
    }

    private func enviar() async {
        guard !enviando, !pidiendoCodigo else { return }
        if conCodigo && !codigoPedido {
            await pedirCodigo()
            return
        }
        if let problema = ReglasDeCuenta.validarContrasenaNueva(
            actual: actual, nueva: nueva, repetida: repetida, conCodigo: conCodigo, codigo: codigo
        ) {
            error = problema
            Haptica.aviso()
            return
        }
        enviando = true
        error = nil
        defer { enviando = false }
        do {
            let datos: Data = try await sesion.cuenta.cambiarContrasena(
                actual: conCodigo ? nil : actual, nueva: nueva, codigo: conCodigo ? codigo : nil
            )
            sesion.guardarSesionNueva(datos)
            Haptica.exito()
            alCambiar("Listo: cambiaste tu contraseña. Cerramos tu sesión en los demás aparatos.")
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            self.error = mensajeDe(error)
        }
    }
}
