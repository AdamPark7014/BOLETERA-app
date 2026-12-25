import Observation
import SwiftUI

/// Lo que vive mientras se espera el código del correo: el código escrito, si se está verificando o reenviando, el error y
/// los envíos de la última hora (el servidor no manda más de 5 por hora ni más de uno cada 45 s). Las reglas están en
/// `Data/CodigoDeAcceso.swift` y se prueban en `CodigoDeAccesoTests`.
@MainActor
@Observable
final class CodigoModelo: Hashable {
    let correo: String
    /// Viene de «Crear cuenta»: el título dice «Confirma tu correo» y no «Revisa tu correo».
    let deAlta: Bool
    /// Ya con sesión, confirmando su correo (Mis boletos): otro texto, sin cambiar de correo ni de cuenta.
    @ObservationIgnored var confirmando = false
    /// Lo que se hace al entrar el código cuando no es la pantalla de Entrar (ahí basta con que haya sesión).
    @ObservationIgnored var alEntrar: (@MainActor () -> Void)?

    var codigo = ""
    var verificando = false
    var reenviando = false
    var error: ErrorCodigo?
    /// «Te mandamos otro código.» tras un reenvío bueno.
    var aviso: String?

    private(set) var envios: [Date]
    /// Hora del último envío: de ahí cuentan los 45 s del botón de reenviar.
    private(set) var enviadoEn: Date
    private(set) var venceEn: Date

    init(correo: String, deAlta: Bool, vigenciaSegundos: Int, ahora: Date = Date()) {
        self.correo = correo.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        self.deAlta = deAlta
        self.envios = [ahora]
        self.enviadoEn = ahora
        self.venceEn = ahora.addingTimeInterval(TimeInterval(vigenciaSegundos))
    }

    nonisolated static func == (a: CodigoModelo, b: CodigoModelo) -> Bool { a === b }
    nonisolated func hash(into hasher: inout Hasher) { hasher.combine(ObjectIdentifier(self)) }

    /// Anota un envío que sí salió (el primero o un «Reenviar»): reinicia los 45 s y cuenta para el tope de la hora.
    func registrarEnvio(vigenciaSegundos: Int, ahora: Date = Date()) {
        envios = envios.filter { (e: Date) -> Bool in ahora.timeIntervalSince(e) < 3600 } + [ahora]
        enviadoEn = ahora
        venceEn = ahora.addingTimeInterval(TimeInterval(vigenciaSegundos))
    }

    /// Cambia el código por la sesión. Si entra, la app deja esta pantalla sola (hay sesión). Un código mal escrito, vencido o
    /// agotado se borra para escribir otro; sin señal se conserva para reintentar con el botón.
    func verificar(sesion: SessionStore) async {
        guard !verificando else { return }
        guard ReglasCodigo.completo(codigo) else {
            error = .incompleto
            Haptica.aviso()
            return
        }
        verificando = true
        error = nil
        aviso = nil
        defer { verificando = false }
        do {
            if confirmando {
                try await sesion.confirmarCorreo(correo: correo, codigo: codigo)
            } else {
                try await sesion.verificarCodigo(correo: correo, codigo: codigo)
            }
            Haptica.exito()
            alEntrar?()
        } catch {
            if esCancelacion(error) { return }
            let motivo: ErrorCodigo = ErrorCodigo.desde(error)
            self.error = motivo
            switch motivo {
            case .incorrecto, .vencido, .sinIntentos: codigo = ""
            default: break
            }
            Haptica.error()
        }
    }

    /// Pide otro código. Solo si ya pasaron los 45 s y no se llegó a los 5 de la hora.
    func reenviar(sesion: SessionStore, ahora: Date = Date()) async {
        guard !reenviando, !verificando else { return }
        guard ReglasCodigo.segundosParaReenviar(enviadoEn: enviadoEn, ahora: ahora) == 0 else { return }
        guard ReglasCodigo.quedanEnvios(envios, ahora: ahora) else {
            let minutos: Int = ReglasCodigo.minutosParaOtroEnvio(envios, ahora: ahora)
            error = .otro(ReglasCodigo.textoDeTopeDeEnvios(minutos: minutos))
            Haptica.aviso()
            return
        }
        reenviando = true
        error = nil
        aviso = nil
        defer { reenviando = false }
        do {
            let vigencia: Int = try await sesion.pedirCodigo(correo: correo)
            registrarEnvio(vigenciaSegundos: vigencia, ahora: ahora)
            codigo = ""
            aviso = "Te mandamos otro código."
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            self.error = ErrorCodigo.desde(error)
            Haptica.error()
        }
    }
}

/// La pantalla del código: «Revisa tu correo» (entrar) o «Confirma tu correo» (cuenta nueva). Seis dígitos con autorrelleno del
/// código que llega por correo; al completarlos se verifica solos. «Reenviar» espera los 45 s que pide el servidor.
@MainActor
struct CodigoView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    @Bindable var modelo: CodigoModelo
    @FocusState private var enfoque: AuthCampo?

    var body: some View {
        MarcoAcceso(
            marca: { (cabecera: CabeceraAuth) in encabezado(cabecera) },
            formulario: { formulario },
            acciones: { (parte: ParteAcciones) in pie(parte) }
        )
        .navigationBarBackButtonHidden(true)
        .toolbar(.hidden, for: .navigationBar)
        .onChange(of: modelo.codigo) { _, nuevo in
            // Al borrar el código tras un error NO se limpia el error (se acaba de poner); al escribir de nuevo, sí.
            if !nuevo.isEmpty {
                if modelo.error != nil { modelo.error = nil }
                if modelo.aviso != nil { modelo.aviso = nil }
            }
            if ReglasCodigo.completo(nuevo), !modelo.verificando {
                Task { await modelo.verificar(sesion: sesion) }
            }
        }
        .task {
            // El teclado sube cuando la pantalla ya terminó de entrar (antes, el empuje lo recortaba).
            try? await Task.sleep(nanoseconds: 450_000_000)
            enfoque = .codigo
        }
    }

    // MARK: Partes

    private func encabezado(_ cabecera: CabeceraAuth) -> some View {
        VStack(alignment: .center, spacing: Esp.s) {
            EncabezadoAcceso(
                titulo: modelo.deAlta || modelo.confirmando ? "Confirma tu correo" : "Revisa tu correo",
                cabecera: cabecera,
                alAtras: { cerrar() },
                icono: "ph_envelope_simple",
                centrado: true
            )
            MensajeAcceso(
                cabecera: cabecera,
                intro: modelo.confirmando
                    ? "Te mandamos un código para confirmar tu correo y ver tus compras y boletos recibidos. Llega a \(modelo.correo)."
                    : "Te mandamos un código de 6 dígitos a \(modelo.correo). Escríbelo aquí.",
                error: nil, aviso: modelo.aviso, altoMin: Esp.xxl, esencial: true, centrado: true
            )
        }
    }

    private var formulario: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            // Seis cuadros sobre un solo campo del sistema (autorrelleno del código del correo, teclado numérico, pegar).
            CampoCodigoAcceso(
                enfoque: $enfoque, texto: $modelo.codigo,
                error: modelo.error?.mensaje,
                ayuda: "Vence en 10 minutos. Si no llega, revisa tu carpeta de spam."
            )
            // «Cambiar correo» a la izquierda y «Reenviar código en 0:42» a la derecha; con letra grande, uno bajo el otro.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Esp.m) {
                    cambiarCorreo(enFila: true)
                    Spacer(minLength: 0)
                    reenvio(enFila: true)
                }
                VStack(alignment: .leading, spacing: 0) {
                    cambiarCorreo(enFila: false)
                    reenvio(enFila: false)
                }
            }
        }
    }

    private func cambiarCorreo(enFila: Bool) -> some View {
        Button { cerrar() } label: {
            Text(modelo.confirmando ? "Ahora no" : "Cambiar correo")
                .font(AuthLetra.enlace)
                .foregroundStyle(piel.v4.goldText)
                .frame(maxWidth: enFila ? nil : CGFloat.infinity, minHeight: Alto.toque, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .fixedSize(horizontal: enFila, vertical: false)
        .accessibilityIdentifier("auth-codigo-cambiar-correo")
    }

    /// «Reenviar código en 0:32» que se vuelve «Reenviar código» a los 45 s; sin envíos en la hora, dice cuánto esperar.
    private func reenvio(enFila: Bool) -> some View {
        TimelineView(.periodic(from: .now, by: 1)) { (contexto: TimelineViewDefaultContext) in
            let ahora: Date = contexto.date
            let faltan: Int = ReglasCodigo.segundosParaReenviar(enviadoEn: modelo.enviadoEn, ahora: ahora)
            let caben: Bool = ReglasCodigo.quedanEnvios(modelo.envios, ahora: ahora)
            let listo: Bool = faltan == 0 && caben && !modelo.reenviando
            Button {
                Task { await modelo.reenviar(sesion: sesion) }
            } label: {
                HStack(spacing: Esp.s) {
                    if modelo.reenviando { ProgressView().tint(piel.v4.goldText) }
                    Text(etiquetaReenvio(faltan: faltan, caben: caben, ahora: ahora))
                        .font(AuthLetra.enlace)
                        .foregroundStyle(listo ? piel.v4.goldText : piel.v4.tx3)
                        .multilineTextAlignment(enFila ? .trailing : .leading)
                }
                .frame(maxWidth: enFila ? nil : CGFloat.infinity, minHeight: Alto.toque, alignment: enFila ? .trailing : .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .disabled(!listo)
            .fixedSize(horizontal: enFila, vertical: false)
            .accessibilityIdentifier("auth-codigo-reenviar")
        }
    }

    private func etiquetaReenvio(faltan: Int, caben: Bool, ahora: Date) -> String {
        if !caben {
            return "Ya mandamos 5 códigos. Espera \(ReglasCodigo.minutosParaOtroEnvio(modelo.envios, ahora: ahora)) min."
        }
        if faltan > 0 { return "Reenviar código en \(ReglasCodigo.cuenta(faltan))" }
        return "Reenviar código"
    }

    @ViewBuilder
    private func pie(_ parte: ParteAcciones) -> some View {
        if parte != .enlace {
            V4Boton(titulo: modelo.deAlta || modelo.confirmando ? "Confirmar" : "Entrar", cargando: modelo.verificando) {
                Task { await modelo.verificar(sesion: sesion) }
            }
            .accessibilityIdentifier("auth-codigo-boton")
        }
    }
}
