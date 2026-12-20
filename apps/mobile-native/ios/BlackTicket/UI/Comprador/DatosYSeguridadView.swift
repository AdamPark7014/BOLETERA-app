import SwiftUI

/// «Datos y seguridad» (Perfil): corregir el nombre y el celular (`PATCH auth/me`), cambiar o crear la contraseña
/// (`POST auth/me/password`) y salir de todos los aparatos (`POST auth/sessions/revoke-all`). Gemelo de
/// `ui/comprador/DatosYSeguridadScreen.kt` (Android). El correo no se edita aquí (es la llave de la cuenta): se enseña y,
/// para cambiarlo, se escribe a soporte.
///
/// No lleva su propio `NavigationStack`: la empuja el Perfil.
@MainActor
struct DatosYSeguridadView: View {
    @Environment(\.piel) private var piel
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
    @State private var listo = false

    private var nombreGuardado: String { sesion.usuario?.nombreCompleto ?? "" }
    private var celularGuardado: String { ValidadorRegistro.celularDiezDigitos(sesion.usuario?.phone ?? "") ?? "" }

    private var hayCambios: Bool {
        ReglasDeCuenta.nombreLimpio(nombre) != ReglasDeCuenta.nombreLimpio(nombreGuardado) || celular != celularGuardado
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                EncabezadoPantalla(titulo: "Datos y seguridad")
                if let aviso { avisoDeExito(aviso) }
                datos
                seguridad
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.mini)
            .padding(.bottom, Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background(piel.fondo.ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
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
            mensaje: "Saldrás de este teléfono y de cualquier otro aparato o navegador donde hayas entrado. Tus boletos no se pierden: al volver a entrar los ves igual.",
            textoAccion: "Cerrar en todos lados",
            peligro: true
        ) {
            Task { await salirDeTodos() }
        }
    }

    // MARK: Partes

    private func avisoDeExito(_ texto: String) -> some View {
        HStack(spacing: Esp.s) {
            IconoBT("ph_check_circle", tam: 24, relleno: true).foregroundStyle(piel.exito)
            Text(texto).font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(Esp.m)
        .background(piel.exito.opacity(0.14), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private var datos: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            etiqueta("Tus datos")
            CampoBT(
                titulo: "Nombre completo",
                texto: Binding(get: { nombre }, set: { nombre = String($0.prefix(160)); errorNombre = nil; aviso = nil }),
                contenido: .name, mayusculas: .words, error: errorNombre
            )
            CampoBT(
                titulo: "Celular (10 dígitos)",
                texto: Binding(
                    get: { celular },
                    set: { celular = ValidadorRegistro.celularMientrasSeEscribe($0); errorCelular = nil; aviso = nil }
                ),
                marcador: "222 123 4567", teclado: .phonePad, contenido: .telephoneNumber, corregir: false,
                error: errorCelular, ayuda: "Lo usamos solo para avisarte de tus boletos.", prefijo: "+52"
            )
            GrupoBT(filas: [
                DatosFila(titulo: "Correo", icono: "ph_envelope_simple", subtitulo: sesion.usuario?.email,
                          chevron: false, colorIcono: ColorModulo.azul, subtituloCompleto: true),
            ])
            Button(action: escribirASoporte) {
                Text("Para cambiar tu correo, escríbenos")
                    .font(Tipo.secundarioSemi).foregroundStyle(piel.acento)
                    .frame(maxWidth: .infinity, minHeight: Alto.toque, alignment: .leading)
                    .padding(.leading, Esp.m)
            }
            .buttonStyle(.plain)
            if let errorDeGuardado { BannerAviso(texto: errorDeGuardado, tipo: .error) }
            BotonBT(titulo: "Guardar cambios", estilo: hayCambios ? .primario : .secundario, cargando: guardando) {
                Task { await guardar() }
            }
            .disabled(guardando)
        }
    }

    private var seguridad: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            GrupoBT(titulo: "Seguridad", filas: [
                DatosFila(titulo: "Contraseña", icono: "ph_key", subtitulo: "Cambiarla o crear una",
                          colorIcono: ColorModulo.morado, accion: { aviso = nil; verContrasena = true }),
                DatosFila(titulo: "Cerrar sesión en todos lados", icono: "ph_device_mobile",
                          subtitulo: "Sales de este teléfono y de cualquier otro aparato", peligro: true,
                          colorIcono: ColorModulo.coral, accion: { errorAlSalir = nil; confirmandoSalida = true },
                          subtituloCompleto: true),
            ])
            if let errorAlSalir { BannerAviso(texto: errorAlSalir, tipo: .error) }
            if let diez = ValidadorRegistro.celularDiezDigitos(celular) {
                Text("Tu celular se guarda como \(ReglasDeCuenta.celularLegible(diez)).")
                    .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                    .padding(.leading, Esp.mini)
            }
        }
        .padding(.top, Esp.s)
    }

    private func etiqueta(_ texto: String) -> some View {
        Text(texto.uppercased())
            .font(Tipo.etiquetaNegrita).foregroundStyle(piel.tintaSuave)
            .padding(.leading, Esp.mini)
            .accessibilityAddTraits(.isHeader)
    }

    // MARK: Acciones

    private func rellenarSiHaceFalta() {
        if nombre.isEmpty && !nombreGuardado.isEmpty { nombre = nombreGuardado }
        if celular.isEmpty && !celularGuardado.isEmpty { celular = celularGuardado }
        listo = true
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
            : "Al cambiarla cerramos tu sesión en los demás aparatos, y este teléfono sigue entrando."
    }

    private var textoDelBoton: String {
        if conCodigo { return codigoPedido ? "Crear contraseña" : "Mandarme el código" }
        return "Cambiar contraseña"
    }

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.m) {
                Text(titulo).font(Tipo.grande).foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(explicacion).font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                campos
                if let error { BannerAviso(texto: error, tipo: .error) }
                BotonBT(titulo: textoDelBoton, cargando: enviando || pidiendoCodigo) { Task { await enviar() } }
                    .disabled(enviando || pidiendoCodigo)
                if correo != nil {
                    BotonBT(
                        titulo: conCodigo ? "Mejor uso mi contraseña actual" : "No tengo contraseña (entro con código)",
                        estilo: .texto
                    ) {
                        conCodigo.toggle()
                        error = nil
                    }
                    .disabled(enviando)
                    if conCodigo && codigoPedido {
                        BotonBT(titulo: "Mandar otro código", estilo: .texto, cargando: pidiendoCodigo) {
                            Task { await pedirCodigo() }
                        }
                        .disabled(enviando || pidiendoCodigo)
                    }
                }
                Text("Usa 8 caracteres o más. Una frase larga es más segura que una palabra.")
                    .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                BotonBT(titulo: "Cancelar", estilo: .texto) { cerrar() }.disabled(enviando)
            }
        }
        .interactiveDismissDisabled(enviando)
    }

    @ViewBuilder
    private var campos: some View {
        if !conCodigo {
            CampoBT(
                titulo: "Contraseña actual",
                texto: Binding(get: { actual }, set: { actual = String($0.prefix(128)); error = nil }),
                contenido: .password, segura: true
            )
        } else if codigoPedido {
            CampoBT(
                titulo: "Código de 6 dígitos",
                texto: Binding(get: { codigo }, set: { codigo = BajaLogica.codigoLimpio($0); error = nil }),
                marcador: "123456", teclado: .numberPad, contenido: .oneTimeCode, mayusculas: .never, corregir: false
            )
        }
        if !conCodigo || codigoPedido {
            CampoBT(
                titulo: "Contraseña nueva (8 o más)",
                texto: Binding(get: { nueva }, set: { nueva = String($0.prefix(128)); error = nil }),
                contenido: .newPassword, segura: true
            )
            CampoBT(
                titulo: "Repite la contraseña nueva",
                texto: Binding(get: { repetida }, set: { repetida = String($0.prefix(128)); error = nil }),
                contenido: .newPassword, segura: true
            )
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
