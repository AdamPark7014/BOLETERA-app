import SwiftUI
import Observation

/// La caja del teléfono: la terminal de la organización y el turno del cajero.
/// Las tres pantallas (Vender, Entregar, Corte) la comparten.
///
/// - Terminal: `POST taquilla/terminal/init-org` devuelve la terminal de la organización y la crea
///   si no existe. Se guarda por organización.
/// - Turno: `POST taquilla/session/start` abre el turno del cajero del token con el fondo de caja.
///   Se guarda por cuenta, para que dos cajeros en el mismo teléfono no compartan turno.
@MainActor
@Observable
final class TaquillaCaja {

    private(set) var usuarioId: String?
    private(set) var organizacionId: String?
    private(set) var nombreCajero = ""
    private(set) var terminal: TaquillaTerminal?
    private(set) var turno: TaquillaTurnoLocal?
    private(set) var abriendo = false
    /// Se pone en `true` cuando la última llamada falló por falta de señal.
    private(set) var sinSenal = false
    /// Sube cuando cambia la cuenta: las pantallas vuelven a cargar.
    private(set) var generacion = 0

    var errorAbrir: String?
    var pedirApertura = false

    /// El servidor devolvió un turno que ya estaba abierto: se dice con fecha y hora, nunca en silencio.
    /// Se pone en `retomadoPendiente` al abrir y pasa a `retomado` cuando la hoja de abrir caja ya se cerró
    /// (dos hojas a la vez no se presentan bien).
    private(set) var retomado: TaquillaRetomado?
    @ObservationIgnored private var retomadoPendiente: TaquillaRetomado?
    /// «Cerrar ese turno y abrir uno nuevo»: la raíz lleva a Corte y el Corte abre el cierre.
    private(set) var cierreRetomadoPendiente = false

    @ObservationIgnored private(set) var servicio: TaquillaServicio?
    let almacen: TaquillaAlmacen
    @ObservationIgnored private var ofrecida = false

    init(almacen: TaquillaAlmacen = TaquillaAlmacen()) {
        self.almacen = almacen
    }

    var abierta: Bool { return turno != nil }

    /// «Caja 1 · Turno de Ana», o «Caja 1 · cerrada».
    var subtitulo: String {
        let nombreCaja: String = terminal?.nombre ?? "Caja 1"
        if turno == nil { return "\(nombreCaja) · cerrada" }
        if nombreCajero.isEmpty { return "\(nombreCaja) · turno abierto" }
        return "\(nombreCaja) · Turno de \(nombreCajero)"
    }

    // MARK: Configuración

    /// Se llama al entrar y cada vez que cambia la cuenta. Si no hay turno guardado, ofrece abrir la caja una vez.
    func configurar(usuario: Usuario?, api: ApiClient) {
        servicio = TaquillaServicio(api: api)
        let nuevoUsuario: String? = usuario?.id
        let nuevaOrganizacion: String? = usuario?.organizacionIdSeguro
        nombreCajero = usuario?.nombreOCorreo ?? ""
        if nuevoUsuario != usuarioId || nuevaOrganizacion != organizacionId {
            usuarioId = nuevoUsuario
            organizacionId = nuevaOrganizacion
            terminal = nil
            turno = nil
            if let org = nuevaOrganizacion {
                terminal = almacen.terminal(organizacionId: org)
            }
            if let uid = nuevoUsuario {
                turno = almacen.turno(usuarioId: uid)
            }
            generacion += 1
            ofrecida = false
        }
        if turno == nil && !ofrecida && nuevoUsuario != nil {
            ofrecida = true
            pedirApertura = true
        }
    }

    // MARK: Abrir y cerrar

    /// Abre el turno con el fondo de caja. Devuelve `true` si quedó abierto.
    func abrirCaja(fondo: Double) async -> Bool {
        if abriendo { return false }
        guard let servicio = self.servicio, let uid = self.usuarioId else {
            errorAbrir = "Todavía no está lista la sesión. Inténtalo de nuevo."
            return false
        }
        guard let org = self.organizacionId else {
            errorAbrir = "Tu cuenta no tiene una organización asignada, así que no puede abrir caja desde el teléfono."
            return false
        }
        abriendo = true
        errorAbrir = nil
        defer { abriendo = false }
        do {
            let abierto = try await iniciarTurno(servicio: servicio, organizacionId: org, fondo: fondo)
            let local = TaquillaTurnoLocal(sessionId: abierto.sessionId, fondo: abierto.fondo, inicio: abierto.inicio)
            almacen.guardarTurno(local, usuarioId: uid)
            turno = local
            sinSenal = false
            retomado = nil
            retomadoPendiente = abierto.retomado ? TaquillaRetomado(inicio: abierto.inicio, fondo: abierto.fondo) : nil
            pedirApertura = false
            return true
        } catch {
            if esCancelacion(error) { return false }
            sinSenal = TaquillaErrores.esSinSenal(error)
            errorAbrir = TaquillaErrores.aviso(error, porOmision: "No pudimos abrir la caja. Inténtalo de nuevo.")
            return false
        }
    }

    /// Busca la terminal (la guardada o la que devuelve el servidor) y abre el turno.
    /// Si el servidor ya no conoce la terminal guardada, la pide otra vez una sola vez.
    private func iniciarTurno(servicio: TaquillaServicio, organizacionId: String, fondo: Double) async throws -> TaquillaTurnoAbierto {
        var intentos = 0
        while true {
            let usar: TaquillaTerminal
            if let guardada = terminal {
                usar = guardada
            } else {
                let nueva = try await servicio.abrirTerminal(organizacionId: organizacionId)
                almacen.guardarTerminal(nueva, organizacionId: organizacionId)
                terminal = nueva
                usar = nueva
            }
            do {
                return try await servicio.abrirTurno(terminalId: usar.id, fondo: fondo)
            } catch {
                intentos += 1
                if TaquillaErrores.terminalNoExiste(error) && intentos < 2 {
                    almacen.borrarTerminal(organizacionId: organizacionId)
                    terminal = nil
                    continue
                }
                throw error
            }
        }
    }

    /// El turno ya no existe (cerrado o el servidor no lo conoce): se olvida el guardado.
    func olvidarTurno() {
        if let uid = usuarioId {
            almacen.borrarTurno(usuarioId: uid)
        }
        turno = nil
        retomado = nil
        retomadoPendiente = nil
        cierreRetomadoPendiente = false
    }

    // MARK: Turno retomado

    /// Se llama cuando la hoja de abrir caja ya se cerró: si el turno era uno que ya estaba abierto, se avisa.
    func mostrarRetomadoSiHay() {
        guard let pendiente = retomadoPendiente else { return }
        retomadoPendiente = nil
        if abierta { retomado = pendiente }
    }

    /// «Seguir con este turno»: el aviso se cierra y la caja sigue como estaba.
    func seguirConTurnoRetomado() {
        retomado = nil
    }

    /// «Cerrar ese turno y abrir uno nuevo»: se pasa al corte con el cierre listo.
    func cerrarTurnoRetomado() {
        retomado = nil
        cierreRetomadoPendiente = true
    }

    func cierreRetomadoAtendido() {
        cierreRetomadoPendiente = false
    }

    /// Cuándo se abrió el turno que está en pantalla (ISO), si se sabe.
    var inicioDelTurno: String? { return turno?.inicio }

    // MARK: Señal

    func notarSenal(sinSenal nuevo: Bool) {
        if sinSenal != nuevo { sinSenal = nuevo }
    }
}

extension Usuario {
    /// Organización de la cuenta, sin textos vacíos.
    var organizacionIdSeguro: String? {
        guard let org = organizationId else { return nil }
        return org.isEmpty ? nil : org
    }
}

// MARK: Hoja «Abrir caja»

/// Pide el fondo de caja (el efectivo con el que se empieza) y abre el turno.
@MainActor
struct TaquillaAbrirCajaView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let caja: TaquillaCaja
    @State private var fondoTexto = ""

    private var fondo: Double {
        return TaquillaDinero.montoDeTexto(fondoTexto) ?? 0
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                encabezado
                importe
                if let error = caja.errorAbrir {
                    BannerAviso(texto: error, tipo: .error, tamano: 17)
                }
                atajos
                TaquillaTeclado(texto: $fondoTexto)
            }
            .padding(16)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(caja.abriendo)
    }

    private var encabezado: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("ABRIR CAJA")
                .font(Tipografia.titulo(34))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            Text("Escribe el efectivo con el que empiezas el turno. Si no hay fondo, déjalo en cero.")
                .font(Tipografia.texto(17))
                .foregroundStyle(piel.tintaSuave)
        }
    }

    private var importe: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Fondo de caja")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            Text(TaquillaDinero.montoTecleado(fondoTexto))
                .font(Tipografia.cifra(52))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .accessibilityLabel("Fondo de caja: \(Formato.moneda(fondo))")
        }
        .tarjeta(piel)
    }

    /// Los fondos que más se usan, a un toque: $0, $500 y $1,000.
    private var atajos: some View {
        HStack(spacing: 8) {
            ForEach(Self.fondosRapidos, id: \.self) { monto in
                TaquillaFicha(titulo: TaquillaDinero.billete(monto), activa: abs(fondo - monto) < 0.004 && !fondoTexto.isEmpty) {
                    fondoTexto = monto == 0 ? "0" : TaquillaDinero.textoDeMonto(monto)
                }
            }
        }
    }

    /// Atajos del fondo de caja (los mismos que en Android).
    static let fondosRapidos: [Double] = [0, 500, 1000]

    private var barra: some View {
        TaquillaBarraInferior {
            BotonPrincipal(titulo: "Abrir caja", icono: "lock.open.fill", cargando: caja.abriendo, alto: 64, tamano: 19) {
                abrir()
            }
            BotonTexto(titulo: "Ahora no", color: piel.tintaSuave, tamano: 17) {
                cerrar()
            }
        }
    }

    private func abrir() {
        let monto = fondo
        Task {
            let listo = await caja.abrirCaja(fondo: monto)
            if listo {
                Haptica.exito()
                cerrar()
            }
        }
    }
}
