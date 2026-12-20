import EventKit
import EventKitUI
import Observation
import SwiftUI
import UserNotifications

// Recordatorios de eventos (avisos locales) y «Añadir al calendario». Lo que se avisa y cuándo lo decide `RecordatoriosLogica`
// (puro, con pruebas); aquí se habla con el teléfono. Los recordatorios no usan servidor ni internet.

/// Programa y borra los avisos locales. Solo toca los que llevan el prefijo de esta función.
@MainActor
enum RecordatoriosLocales {
    /// Interruptor de la persona. Encendido por omisión: sin permiso del sistema no se programa nada.
    static let llaveActivos = "comprador.recordatorios"

    static var activos: Bool {
        (UserDefaults.standard.object(forKey: llaveActivos) as? Bool) ?? true
    }

    static func fijarActivos(_ valor: Bool) {
        UserDefaults.standard.set(valor, forKey: llaveActivos)
    }

    /// Lo que el sistema permite hoy: `notDetermined` = todavía no se le ha preguntado.
    static func permiso() async -> UNAuthorizationStatus {
        await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    }

    static func puedeAvisar(_ estado: UNAuthorizationStatus) -> Bool {
        estado == .authorized || estado == .provisional || estado == .ephemeral
    }

    /// Pregunta al sistema (la primera vez sale su ventana). Devuelve si quedó permitido.
    @discardableResult
    static func pedirPermiso() async -> Bool {
        let concedido: Bool = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
        return concedido
    }

    /// Pone los avisos al día con la cartera: borra los de antes y programa los que vienen. Con el interruptor apagado o sin permiso
    /// deja la cuenta en cero. No pregunta permiso por su cuenta (lo hace la persona al encender o desde su boleto).
    static func reprogramar(carteras: [Wallet], ahora: Date = Date()) async {
        let centro = UNUserNotificationCenter.current()
        await borrarProgramados(centro)
        guard activos, puedeAvisar(await permiso()) else { return }
        let plan: [Recordatorio] = Array(
            RecordatoriosLogica.plan(RecordatoriosLogica.eventosRecordables(carteras, ahora: ahora), ahora: ahora)
                .prefix(RecordatoriosLogica.maximoProgramados)
        )
        for r in plan {
            let textos = RecordatoriosLogica.texto(r)
            let contenido = UNMutableNotificationContent()
            contenido.title = textos.titulo
            contenido.body = textos.cuerpo
            contenido.sound = .default
            contenido.threadIdentifier = "recordatorio.\(r.evento.id)"
            let partes: DateComponents = Calendar.current.dateComponents(
                [.year, .month, .day, .hour, .minute, .second], from: r.cuando
            )
            let disparo = UNCalendarNotificationTrigger(dateMatching: partes, repeats: false)
            try? await centro.add(UNNotificationRequest(identifier: r.identificador, content: contenido, trigger: disparo))
        }
    }

    /// Al cerrar sesión: nada de la cuenta anterior avisa en este teléfono.
    static func olvidar() async {
        await borrarProgramados(UNUserNotificationCenter.current())
    }

    private static func borrarProgramados(_ centro: UNUserNotificationCenter) async {
        let pendientes = await centro.pendingNotificationRequests()
        let ids: [String] = pendientes.map { (p: UNNotificationRequest) -> String in p.identifier }
            .filter { (i: String) -> Bool in i.hasPrefix(RecordatoriosLogica.prefijo) }
        if !ids.isEmpty { centro.removePendingNotificationRequests(withIdentifiers: ids) }
    }
}

// MARK: Añadir al calendario

/// La hoja del sistema para añadir el evento a un calendario: la persona elige el calendario y confirma. Desde iOS 17 esta hoja
/// no pide permiso de calendario (corre en otro proceso), así que no hay ventana de permiso de por medio.
struct AnadirAlCalendarioHoja: UIViewControllerRepresentable {
    let evento: EventoParaCalendario
    let alTerminar: () -> Void

    func makeUIViewController(context: Context) -> EKEventEditViewController {
        let almacen = EKEventStore()
        let nuevo = EKEvent(eventStore: almacen)
        nuevo.title = evento.titulo
        nuevo.startDate = evento.inicio
        nuevo.endDate = evento.fin
        nuevo.location = evento.lugar
        nuevo.notes = "Tu boleto está en la app Black Ticket y funciona sin señal."
        for segundos in evento.alarmas { nuevo.addAlarm(EKAlarm(relativeOffset: -segundos)) }
        nuevo.calendar = almacen.defaultCalendarForNewEvents
        let controlador = EKEventEditViewController()
        controlador.eventStore = almacen
        controlador.event = nuevo
        controlador.editViewDelegate = context.coordinator
        return controlador
    }

    func updateUIViewController(_ controlador: EKEventEditViewController, context: Context) {}

    func makeCoordinator() -> Coordinador { Coordinador(alTerminar: alTerminar) }

    final class Coordinador: NSObject, EKEventEditViewDelegate {
        let alTerminar: () -> Void
        init(alTerminar: @escaping () -> Void) { self.alTerminar = alTerminar }

        func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
            alTerminar()
        }
    }
}

// MARK: Ajuste en el Perfil

/// «Recordatorios de mis eventos»: el interruptor, qué avisa y, si el sistema no lo permite, cómo arreglarlo.
@MainActor
struct AjustesDeRecordatoriosView: View {
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL
    @Environment(\.scenePhase) private var escena
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav

    @State private var encendido = RecordatoriosLocales.activos
    @State private var estado: UNAuthorizationStatus = .notDetermined

    private var permitido: Bool { RecordatoriosLocales.puedeAvisar(estado) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                EncabezadoPantalla(titulo: "Recordatorios", subtitulo: "Avisos en este teléfono, sin internet")
                HStack(spacing: Esp.s + Esp.mini) {
                    IconoBT("ph_bell_ringing", tam: 24, relleno: false)
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                    Toggle(isOn: Binding(get: { encendido }, set: { (nuevo: Bool) in Task { await cambiar(nuevo) } })) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Recordatorios de mis eventos").font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
                            Text(resumen).font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .tint(piel.acento)
                    .accessibilityIdentifier("recordatorios.interruptor")
                }
                .padding(Esp.m)
                .tarjeta(piel)
                if encendido && !permitido && estado != .notDetermined {
                    VStack(alignment: .leading, spacing: Esp.s) {
                        BannerAviso(
                            texto: "Las notificaciones de Black Ticket están apagadas en este teléfono. Actívalas en Ajustes para recibir los recordatorios.",
                            tipo: .aviso
                        )
                        BotonBT(titulo: "Abrir Ajustes", estilo: .secundario, icono: "ph_gear") {
                            if let url = URL(string: UIApplication.openSettingsURLString) { abrirURL(url) }
                        }
                    }
                }
                Text("Te avisamos un día antes y dos horas antes de cada evento del que tengas boleto. Si el evento se cancela, el aviso se quita solo.")
                    .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                    .padding(.horizontal, Esp.mini)
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.mini)
            .padding(.bottom, Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
        .background(piel.fondo.ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
        .task { estado = await RecordatoriosLocales.permiso() }
        // Al volver de Ajustes del sistema se vuelve a leer el permiso y se ponen los avisos al día.
        .onChange(of: escena) { _, nueva in
            if nueva == .active {
                Task {
                    estado = await RecordatoriosLocales.permiso()
                    await RecordatoriosLocales.reprogramar(carteras: nav.carteras)
                }
            }
        }
    }

    private var resumen: String {
        if !encendido { return "Apagados: no te avisamos antes de tus eventos" }
        if estado == .notDetermined { return "Un día y dos horas antes · falta tu permiso" }
        return permitido ? "Un día y dos horas antes" : "Encendidos, pero el teléfono no los deja sonar"
    }

    private func cambiar(_ nuevo: Bool) async {
        encendido = nuevo
        RecordatoriosLocales.fijarActivos(nuevo)
        if nuevo, await RecordatoriosLocales.permiso() == .notDetermined {
            await RecordatoriosLocales.pedirPermiso()
        }
        estado = await RecordatoriosLocales.permiso()
        await RecordatoriosLocales.reprogramar(carteras: nav.carteras)
        if nuevo { Haptica.exito() } else { Haptica.toque(.light) }
    }
}

/// Una invitación pequeña dentro del boleto, solo mientras el sistema aún no ha sido consultado: «Recibe recordatorios».
@MainActor
struct InvitacionARecordatorios: View {
    @Environment(\.piel) private var piel
    @Environment(CompradorNavegacion.self) private var nav
    @State private var estado: UNAuthorizationStatus = .authorized
    @State private var ocupado = false

    var body: some View {
        Group {
            if estado == .notDetermined && RecordatoriosLocales.activos {
                HStack(alignment: .center, spacing: Esp.s + Esp.mini) {
                    IconoBT("ph_bell_ringing", tam: 22, relleno: false)
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("¿Te recordamos tu evento?").font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
                        Text("Un día antes y dos horas antes. Sin internet.")
                            .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Button {
                        Task {
                            ocupado = true
                            await RecordatoriosLocales.pedirPermiso()
                            estado = await RecordatoriosLocales.permiso()
                            await RecordatoriosLocales.reprogramar(carteras: nav.carteras)
                            ocupado = false
                        }
                    } label: {
                        Text("Activar").font(Tipo.cuerpoSemi).foregroundStyle(piel.acento)
                            .frame(minWidth: Alto.toque, minHeight: Alto.toque)
                    }
                    .buttonStyle(.plain)
                    .disabled(ocupado)
                    .accessibilityIdentifier("recordatorios.activar")
                }
                .padding(Esp.m)
                .tarjeta(piel)
            }
        }
        .task { estado = await RecordatoriosLocales.permiso() }
    }
}
