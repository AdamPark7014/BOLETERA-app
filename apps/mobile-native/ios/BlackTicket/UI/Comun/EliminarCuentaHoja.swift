import SwiftUI

/// «Eliminar mi cuenta»: la hoja de la baja real (`DELETE /auth/me`). Gemela de `ui/EliminarCuenta.kt` de Android.
///
/// Qué pasa, en orden:
///  1. Se pide reconfirmar quién es: la contraseña, o —si la cuenta entra con Google o con Apple— confirmar con ese
///     proveedor (una hoja del sistema; nunca se escribe nada).
///  2. Si hay boletos de eventos que aún no pasan, se enseñan y se pide aceptar perderlos (segunda llamada con
///     `?confirmar=true` y una prueba NUEVA de Google o Apple).
///  3. Con el 200 se borra todo lo del teléfono y la app vuelve a Entrar con «Tu cuenta se eliminó.».
/// Un rechazo (administrador único, reventa activa, depósito pendiente…) se dice con sus palabras y no cierra la sesión.
/// La lógica vive en `Data/EliminarCuenta.swift` (`FlujoBaja`) y se prueba sin pantallas.
@MainActor
struct EliminarCuentaHoja: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.openURL) private var abrirURL

    @State private var flujo: FlujoBaja

    init(sesion: SessionStore) {
        _flujo = State(initialValue: FlujoBaja(
            servicio: BajaApi(api: sesion.api, correo: sesion.usuario?.email),
            metodoInicial: sesion.metodoDeAcceso,
            disponibles: DisponibilidadSocial.compartida.metodosDeReauth,
            // En cuanto el servidor confirma, se borra lo del teléfono y se sale: no depende de que la hoja siga aquí.
            alEliminada: { sesion.borrarTodoPorBaja() },
            // Si el servidor dice que no atiende a Google o a Apple, su botón deja de salir en toda la app.
            alProveedorNoDisponible: { DisponibilidadSocial.compartida.ocultar($0) }
        ))
    }

    private var estado: EstadoBaja { flujo.estado }

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: 0) {
                if estado.paso == .confirmarBoletos {
                    pasoBoletos
                } else {
                    pasoCredencial
                }
            }
        }
        // Mientras se envía, la hoja no se cierra ni con un deslizón.
        .interactiveDismissDisabled(estado.enviando || estado.paso == .eliminada)
        .onChange(of: estado.sesionVencida) { _, vencio in
            // El 401 ya cerró la sesión (`SessionStore`): no hay nada que eliminar con una sesión que no sirve.
            if vencio { cerrar() }
        }
        // Qué vías atiende el servidor puede haber cambiado desde que se abrió la app: se pregunta al abrir la hoja. Mientras
        // la persona no escriba nada, la hoja se arma con lo que el servidor diga (Google si lo atiende; si no, el código).
        .task {
            await DisponibilidadSocial.compartida.refrescar(api: sesion.api)
            flujo.actualizarDisponibles(DisponibilidadSocial.compartida.metodosDeReauth)
        }
    }

    // MARK: Paso 1: reconfirmar

    private var pasoCredencial: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            Text("Eliminar mi cuenta").font(Tipo.subtitulo).foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            Text("Pierdes el acceso a tus boletos, tu historial y tus datos. No se puede deshacer.")
                .font(Tipo.cuerpo).foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)

            if !estado.soloSoporte {
                if let proveedor = estado.metodo.proveedor {
                    Text("Tu cuenta entra con \(proveedor.nombre). Te pediremos confirmar con tu cuenta de \(proveedor.nombre).")
                        .font(Tipo.cuerpo).foregroundStyle(piel.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                } else if estado.metodo == .codigo {
                    campoDelCodigo
                } else {
                    Text("Para eliminarla, confirma que eres tú.").font(Tipo.cuerpo).foregroundStyle(piel.tinta)
                    CampoBT(
                        titulo: "Contraseña",
                        texto: Binding(get: { estado.contrasena }, set: { flujo.escribirContrasena($0) }),
                        marcador: "Tu contraseña",
                        contenido: .password, mayusculas: .never, error: estado.errorContrasena, segura: true,
                        alAceptar: { confirmar() }
                    )
                    .disabled(estado.enviando)
                }
            }
            mensaje

            VStack(spacing: Esp.s) {
                if estado.soloSoporte {
                    BotonBT(titulo: "Escribir a soporte", accion: escribirASoporte)
                } else {
                    BotonBT(
                        titulo: textoDelBoton(boletos: false), cargando: estado.enviando || estado.pidiendoCodigo,
                        peligro: true, accion: confirmar
                    )
                    if !estado.enviando { alternativas }
                }
                BotonBT(titulo: "Conservar mi cuenta", estilo: .texto, accion: conservar)
                    .disabled(estado.enviando)
            }
            .padding(.top, Esp.s)
        }
    }

    /// El código de 6 dígitos que llega al correo (cuentas sin contraseña). Mientras no se pida, solo se explica; cuando ya se
    /// mandó, se escribe aquí y se puede pedir otro.
    @ViewBuilder
    private var campoDelCodigo: some View {
        if estado.codigoPedido {
            Text(estado.correoDelCodigo.map { "Te mandamos un código de 6 dígitos a \($0). Escríbelo para confirmar que eres tú." }
                ?? "Te mandamos un código de 6 dígitos a tu correo. Escríbelo para confirmar que eres tú.")
                .font(Tipo.cuerpo).foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
            CampoBT(
                titulo: "Código de 6 dígitos",
                texto: Binding(get: { estado.codigo }, set: { flujo.escribirCodigo($0) }),
                marcador: "123456", teclado: .numberPad, contenido: .oneTimeCode, mayusculas: .never, corregir: false,
                error: estado.errorCodigo,
                alAceptar: { confirmar() }
            )
            .disabled(estado.enviando)
            BotonBT(titulo: "Mandarme otro código", estilo: .texto, cargando: estado.pidiendoCodigo) {
                Task { await flujo.pedirCodigo() }
            }
            .disabled(estado.enviando)
            if estado.faltaCorreo {
                BotonBT(titulo: "Usar otro correo", estilo: .texto) { flujo.usarOtroCorreo() }
                    .disabled(estado.enviando || estado.pidiendoCodigo)
            }
        } else if estado.faltaCorreo {
            // Esta sesión no sabe el correo de la cuenta: se pide aquí en lugar de mandar a soporte.
            Text("Para eliminarla, escribe el correo con el que creaste tu cuenta y te mandamos un código de 6 dígitos para confirmar que eres tú.")
                .font(Tipo.cuerpo).foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
            CampoBT(
                titulo: "Correo de tu cuenta",
                texto: Binding(get: { estado.correo }, set: { flujo.escribirCorreo($0) }),
                marcador: "nombre@correo.com", teclado: .emailAddress, contenido: .emailAddress, mayusculas: .never,
                corregir: false, error: estado.errorCorreo,
                alAceptar: { Task { await flujo.pedirCodigo() } }
            )
            .disabled(estado.pidiendoCodigo)
        } else {
            Text("Para eliminarla, confirma que eres tú: te mandamos un código de 6 dígitos a tu correo.")
                .font(Tipo.cuerpo).foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Una cuenta con contraseña Y Google pide la contraseña aunque se haya entrado con Google: se puede escoger.
    @ViewBuilder
    private var alternativas: some View {
        if estado.metodo != .contrasena {
            BotonBT(titulo: "Usar mi contraseña", estilo: .texto) { flujo.cambiarMetodo(.contrasena) }
            if estado.ofreceCodigo && estado.metodo != .codigo {
                BotonBT(titulo: "Confirmar con un código al correo", estilo: .texto) { flujo.cambiarMetodo(.codigo) }
            }
        } else {
            if estado.ofreceCodigo {
                BotonBT(titulo: "Confirmar con un código al correo", estilo: .texto) { flujo.cambiarMetodo(.codigo) }
            }
            if DisponibilidadSocial.compartida.apple {
                BotonBT(titulo: "Confirmar con Apple", estilo: .texto) { flujo.cambiarMetodo(.apple) }
            }
            if DisponibilidadSocial.compartida.google {
                BotonBT(titulo: "Confirmar con Google", estilo: .texto) { flujo.cambiarMetodo(.google) }
            }
        }
    }

    // MARK: Paso 2: boletos que se pierden

    private var pasoBoletos: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            Text("Vas a perder tus boletos").font(Tipo.subtitulo).foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            Text(textoDeBoletos(total: estado.totalBoletos))
                .font(Tipo.cuerpo).foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            GrupoBT(filas: estado.boletos.map { boleto in
                DatosFila(titulo: boleto.evento, icono: "ticket", subtitulo: boleto.detalle.isEmpty ? nil : boleto.detalle, chevron: false)
            })
            let faltan = estado.totalBoletos - estado.boletos.count
            if faltan > 0 {
                Text(faltan == 1 ? "Y 1 boleto más." : "Y \(faltan) boletos más.")
                    .font(piel.tipoSecundario).foregroundStyle(piel.tintaSuave)
            }
            if estado.metodo == .codigo {
                // El código del paso anterior ya se gastó: para eliminar se pide uno nuevo.
                campoDelCodigo
            }
            mensaje

            VStack(spacing: Esp.s) {
                BotonBT(
                    titulo: textoDelBoton(boletos: true), cargando: estado.enviando || estado.pidiendoCodigo,
                    peligro: true, accion: confirmar
                )
                BotonBT(titulo: "Conservar mi cuenta", estilo: .texto, accion: conservar)
                    .disabled(estado.enviando)
            }
            .padding(.top, Esp.s)
        }
    }

    // MARK: Piezas

    @ViewBuilder
    private var mensaje: some View {
        if let texto = estado.mensaje ?? (estado.paso == .confirmarBoletos ? estado.errorContrasena : nil) {
            BannerAviso(texto: texto, tipo: .error, tamano: 14)
                .accessibilityElement(children: .combine)
        }
    }

    private func textoDelBoton(boletos: Bool) -> String {
        if let proveedor = estado.metodo.proveedor { return "Confirmar con \(proveedor.nombre) y eliminar" }
        // Con código, el primer toque lo manda al correo y el segundo elimina.
        if estado.metodo == .codigo && !estado.codigoPedido { return "Mandarme el código" }
        return boletos ? "Eliminar y perder mis boletos" : "Eliminar mi cuenta"
    }

    private func textoDeBoletos(total: Int) -> String {
        total == 1
            ? "Tienes 1 boleto de un evento que aún no pasa. Si eliminas tu cuenta, lo pierdes."
            : "Tienes \(total) boletos de eventos que aún no pasan. Si eliminas tu cuenta, los pierdes."
    }

    private func confirmar() {
        let sesion = sesion
        Task {
            await flujo.confirmar(obtenerPrueba: { proveedor in
                await PruebaDeProveedor.obtener(proveedor, sesion: sesion)
            })
        }
    }

    private func conservar() {
        guard !estado.enviando else { return }
        flujo.reiniciar()
        cerrar()
    }

    private func escribirASoporte() {
        let usuario = sesion.usuario
        if let url = Soporte.urlBajaDeCuenta(nombre: usuario?.nombreCompleto, correo: usuario?.email) {
            abrirURL(url)
        }
    }
}
