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

    /// Cobros de tarjeta que pasaron en la terminal y no tienen venta (TQ6-01): se ven en el Corte hasta resolverlos.
    private(set) var incidentes: [TaquillaIncidenteCobro] = []
    @ObservationIgnored private let almacenIncidentes = TaquillaIncidentesAlmacen()

    /// Devoluciones por hacer (409 `SETTLEMENT_REFUND_REQUIRED`, o una venta cancelada con la terminal ya cobrada): la pantalla
    /// «Devuelve $X al cliente» sale hasta que el cajero toca «Ya lo devolví». Se guardan en el teléfono: cerrar la app no las pierde.
    private(set) var devoluciones: [TaquillaDevolucion] = []
    @ObservationIgnored private let almacenDevoluciones = TaquillaDevolucionesAlmacen()
    /// La hoja de cobro está en pantalla: la pantalla de devolver espera a que se cierre (no se presentan dos a la vez).
    var hojaDeCobroAbierta = false

    /// T5: las ventas en efectivo que se hicieron sin señal y esperan para llegar al servidor.
    private(set) var cola = TaquillaCola()
    /// Mientras se envía la cola.
    private(set) var sincronizando = false
    /// Se está cerrando el turno (hoja de cierre): la cola no se envía mientras tanto, para que no cambie entre comprobar el PIN y
    /// cerrar.
    var cierreEnCurso = false
    /// Sube cada vez que el servidor registró ventas de la cola: Vender y Corte vuelven a cargar.
    private(set) var enviadasGeneracion = 0
    @ObservationIgnored private let almacenCola = TaquillaColaAlmacen()
    /// El reloj de la cola (segundos desde 1970). Las pruebas lo adelantan para no esperar los reintentos espaciados.
    @ObservationIgnored var reloj: () -> Double = { () -> Double in Date().timeIntervalSince1970 }

    @ObservationIgnored private(set) var servicio: TaquillaServicio?
    let almacen: TaquillaAlmacen
    @ObservationIgnored private var ofrecida = false

    init(almacen: TaquillaAlmacen = TaquillaAlmacen()) {
        self.almacen = almacen
    }

    var abierta: Bool { return turno != nil }

    /// «Caja 1 · Turno de Ana», o «Caja 1 · cerrada».
    var subtitulo: String {
        return subtituloDeCaja(corto: false)
    }

    /// TQ7-06: «Caja 1 · Turno de Cajero» (solo el primer nombre): lo usa la cabecera compacta (teléfono acostado) para que el
    /// subtítulo quepa en dos renglones a letra legible, sin cortarse.
    var subtituloCorto: String {
        return subtituloDeCaja(corto: true)
    }

    private func subtituloDeCaja(corto: Bool) -> String {
        return TaquillaSubtituloCaja.texto(
            nombreCaja: terminal?.nombre ?? "Caja 1",
            turnoAbierto: turno != nil,
            cajero: nombreCajero,
            corto: corto
        )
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
                incidentes = almacenIncidentes.lista(usuarioId: uid)
                devoluciones = almacenDevoluciones.lista(usuarioId: uid)
                cola = almacenCola.leer(usuarioId: uid)
            } else {
                incidentes = []
                devoluciones = []
                cola = TaquillaCola()
            }
            generacion += 1
            ofrecida = false
        }
        if turno == nil && !ofrecida && nuevoUsuario != nil {
            ofrecida = true
            pedirApertura = true
        }
    }

    // MARK: Cobros sin venta (TQ6-01)

    /// Guarda el incidente (reemplaza el del mismo cobro) para que el Corte lo enseñe hasta que se resuelva.
    func registrarIncidente(_ incidente: TaquillaIncidenteCobro) {
        incidentes = TaquillaIncidentes.agregar(incidente, a: incidentes)
        guardarIncidentes()
    }

    /// Quita el incidente: la persona lo resolvió, o el cobro sin confirmar resultó registrado.
    func resolverIncidente(id: String) {
        let quedan: [TaquillaIncidenteCobro] = TaquillaIncidentes.quitar(id: id, de: incidentes)
        if quedan.count == incidentes.count { return }
        incidentes = quedan
        guardarIncidentes()
    }

    private func guardarIncidentes() {
        guard let uid = usuarioId else { return }
        almacenIncidentes.guardar(incidentes, usuarioId: uid)
    }

    // MARK: Devolver al cliente (409 «por devolver»)

    /// La que sigue por hacer: la más vieja primero.
    var devolucionActual: TaquillaDevolucion? { return devoluciones.first }

    /// Guarda la devolución (reemplaza la del mismo folio). Se queda hasta `resolverDevolucion`.
    func registrarDevolucion(_ devolucion: TaquillaDevolucion) {
        devoluciones = TaquillaDevoluciones.agregar(devolucion, a: devoluciones)
        guardarDevoluciones()
    }

    /// «Ya lo devolví»: el cajero devolvió el dinero.
    func resolverDevolucion(id: String) {
        let quedan: [TaquillaDevolucion] = TaquillaDevoluciones.quitar(id: id, de: devoluciones)
        if quedan.count == devoluciones.count { return }
        devoluciones = quedan
        guardarDevoluciones()
    }

    private func guardarDevoluciones() {
        guard let uid = usuarioId else { return }
        almacenDevoluciones.guardar(devoluciones, usuarioId: uid)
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

    /// El teléfono perdió o recuperó la red. Con red otra vez se envían las ventas guardadas.
    func cambioDeRed(hay: Bool) {
        notarSenal(sinSenal: !hay)
        if hay && !cola.estaVacia {
            Task { await sincronizarCola() }
        }
    }

    // MARK: Ventas sin señal (T5)

    /// Ventas guardadas que aún no llegan al servidor.
    var pendientesSinSenal: Int { return cola.cantidad }

    /// Lo vendido en efectivo sin señal que el servidor todavía no cuenta (se suma al efectivo del corte).
    var totalSinEnviar: Double { return cola.totalPendiente }

    /// Las que el servidor ya rechazó por otra causa (turno, lugares…): piden a una persona y se reintentan con «Reintentar».
    var rechazadasSinSenal: [TaquillaVentaEnCola] { return cola.rechazadasSinConflicto }

    /// «Por revisar»: el cliente ya pagó y el servidor contestó un 409 del cobro (total cambiado, por devolver, venta fallida) o
    /// todavía está terminando la venta (`ORDER_PENDING`). Las tres primeras ni se descartan ni se reenvían solas: las resuelve el
    /// cajero. Las «en proceso» se reenvían solas, espaciadas, con la misma clave.
    var porRevisar: [TaquillaVentaEnCola] { return cola.porRevisar }

    /// Las que el servidor todavía está terminando (`ORDER_PENDING`): no se devuelve ni se cobra otra vez.
    var enProceso: [TaquillaVentaEnCola] { return cola.enProceso }

    /// ¿Un supervisor puede cerrar la caja con su PIN dejando las ventas «Por revisar»? Solo si TODO lo que bloquea el cierre son
    /// ventas «en proceso» con más de 15 minutos y al menos 3 reintentos.
    var cierreConSupervisorPosible: Bool {
        return TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: cola.ventas, ahora: reloj())
    }

    /// ¿Alguna «en proceso» ya toca reintentarse sola? Lo mira el ciclo de envío de la raíz (cada pocos segundos).
    func hayEnProcesoPorReintentar() -> Bool {
        return cola.hayEnProcesoPorReintentar(ahora: reloj())
    }

    /// Guarda una venta hecha sin señal. El mismo `clientSaleId` no se guarda dos veces.
    func encolar(_ venta: TaquillaVentaEnCola) {
        if cola.agregar(venta) { guardarCola() }
    }

    private func guardarCola() {
        guard let uid = usuarioId else { return }
        almacenCola.guardar(cola, usuarioId: uid)
    }

    /// «Ya devolví» o «Ya la resolví»: el cajero resolvió una venta por revisar con el cliente. Es lo ÚNICO que la saca de la cola
    /// sin que el servidor la haya registrado.
    /// Una venta «en proceso» NO se resuelve así: todavía puede completarse en el servidor, y dar por devuelta o perdida una venta que
    /// se completa es dinero (se sale sola de la cola cuando el servidor la acepta).
    func resolverPorRevisar(clientSaleId: String) {
        guard cola.porRevisarConAccion.contains(where: { (v: TaquillaVentaEnCola) in v.clientSaleId == clientSaleId }) else { return }
        cola.quitar(clientSaleId: clientSaleId)
        guardarCola()
    }

    /// «Confirmar $B y enviar»: el cajero cobró la diferencia al cliente. La misma venta (misma `clientSaleId`) sale con el total
    /// nuevo.
    func confirmarTotalDeLaCola(clientSaleId: String) async {
        guard cola.confirmarTotal(clientSaleId: clientSaleId) else { return }
        guardarCola()
        await sincronizarCola()
    }

    /// Manda las ventas guardadas, una por una, de la más vieja a la más nueva. Las que el servidor ya rechazó no se vuelven a
    /// mandar solas (`reintentarRechazadas`: «Reintentar» en el Corte). Sin señal se detiene y vuelve a intentar cuando haya.
    /// Las «en proceso» (`ORDER_PENDING`) salen solas cuando toca su turno (15 s, 30 s, 1 min, 2 min y cada 5 min) o con
    /// `ahoraManual` («Reintentar ahora»), y nunca dos veces pegadas: un doble toque no manda dos envíos.
    func sincronizarCola(reintentarRechazadas: Bool = false, ahoraManual: Bool = false) async {
        if sincronizando || cierreEnCurso || cola.estaVacia { return }
        guard let servicio = self.servicio, let terminal = self.terminal else { return }
        sincronizando = true
        defer { sincronizando = false }
        var registradas: Int = 0
        // Las «por revisar» (409 del cobro) no salen nunca solas ni con «Reintentar»: repetir la misma `clientSaleId` daría el mismo
        // 409 en bucle, y con otra clave se cobraría de nuevo al cliente. Salen solo cuando el cajero confirma el total nuevo
        // (`confirmarTotalDeLaCola`), y entonces ya no tienen `conflicto`. La excepción son las «en proceso»: el servidor todavía las
        // está terminando, así que se reenvían solas con la MISMA clave y espaciadas.
        let ahora: Double = reloj()
        let porEnviar: [TaquillaVentaEnCola] = cola.ventas.filter { (v: TaquillaVentaEnCola) -> Bool in
            TaquillaCola.puedeEnviarse(v, ahora: ahora, reintentarRechazadas: reintentarRechazadas, ahoraManual: ahoraManual)
        }
        for venta in porEnviar {
            // Una «en proceso» cuenta el envío ANTES de la respuesta: con un fallo de red o un 5xx también espera su turno y respeta los 5 s.
            cola.anotarEnvio(clientSaleId: venta.clientSaleId, ahora: reloj())
            do {
                let resultado: TaquillaResultadoSync = try await servicio.sincronizar(terminalId: terminal.id, ventas: [venta])
                if resultado.aceptada {
                    cola.quitar(clientSaleId: venta.clientSaleId)
                    registradas += 1
                } else if resultado.rechazadas > 0 {
                    if let conflicto = resultado.conflicto(para: venta.clientSaleId) {
                        cola.marcarConflicto(clientSaleId: venta.clientSaleId, conflicto: conflicto, ahora: reloj())
                    } else {
                        cola.marcarRechazo(
                            clientSaleId: venta.clientSaleId, motivo: TaquillaSinSenal.motivoDeRechazo(resultado.errores)
                        )
                    }
                } else {
                    cola.marcarIntento(clientSaleId: venta.clientSaleId)
                }
                guardarCola()
                notarSenal(sinSenal: false)
            } catch {
                if esCancelacion(error) { break }
                switch TaquillaFallaDeEnvio.de(error) {
                case .sinConfirmar where venta.conflicto?.tipo == .enProceso:
                    // Ya estaba «en proceso»: un 5xx en su reintento no es otra respuesta del servidor. Sigue igual y espera su
                    // turno contado desde ESE envío (no suma reintentos ni reinicia los 30 s).
                    cola.marcarIntento(clientSaleId: venta.clientSaleId)
                case .sinConfirmar(let motivo):
                    // 5xx, tiempo agotado, corte a medio envío: no se sabe si llegó → «en proceso», misma clave, en «Por revisar».
                    cola.marcarConflicto(
                        clientSaleId: venta.clientSaleId, conflicto: TaquillaFallaDeEnvio.conflictoSinConfirmar(motivo), ahora: reloj()
                    )
                case .noLlego, .rechazo:
                    cola.marcarIntento(clientSaleId: venta.clientSaleId)
                }
                guardarCola()
                if TaquillaErrores.esSinSenal(error) { notarSenal(sinSenal: true) }
                // Sin señal o con el servidor caído no tiene caso seguir: se intenta de nuevo más tarde.
                break
            }
        }
        if registradas > 0 { enviadasGeneracion += 1 }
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

/// El alto que ocupa el encabezado de la hoja (título, importe y atajos): con él se sabe cuánto queda para el teclado.
private struct AltoEncabezadoCajaClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

/// Pide el fondo de caja (el efectivo con el que se empieza) y abre el turno.
///
/// - El teclado numérico NUNCA se corta: se mide lo que queda libre y, si las 4 filas caben con teclas de 56 pt o más
///   (`ReglasTeclado`), se dibuja con el alto exacto; si no (letra enorme, iPhone chico), en su lugar va un campo con el
///   teclado decimal del teléfono y las mismas reglas (`filtrarMonto`).
/// - En iPad el teclado va centrado y de máximo 480 pt; con el aparato acostado, el encabezado a un lado y el teclado
///   completo al otro.
/// - El botón vive FIJO abajo, fuera del desplazamiento. Abrir el turno pide al servidor: tiene sus cuatro estados
///   (`EstadoApertura`): listo, abriendo (progreso y «Abriendo el turno…»), sin señal (botón apagado y dice por qué) y
///   error con «Reintentar».
/// - Con el teléfono acostado la barra de botones es una sola fila baja («Abrir caja» y «Ahora no» juntos): no se come
///   el 40 % de la pantalla y el teclado de la caja y los atajos quedan a la vista (TQ-07).
/// - Un solo control para el fondo: con el teclado de la caja, el número grande; si el teclado no cabe, el campo, y
///   entonces el número grande no se repite (TQ-07).
/// - Corte v2 (§4.6): al abrir, UN toque con el fondo de siempre («Abrir con $500», el del último turno de esta cuenta) y,
///   debajo, «Otro monto», que muestra en la MISMA hoja el teclado y los atajos $0 · $500 · $1,000. «Ahora no» va arriba, en
///   el título, y libera el pie para el botón principal.
@MainActor
struct TaquillaAbrirCajaView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let caja: TaquillaCaja
    @State private var fondoTexto = ""
    @State private var enLinea = true
    @State private var red = MonitorRedPuerta()
    @State private var altoEncabezado: CGFloat = 0
    /// Mientras se abre el turno el acomodo no cambia (el aviso de abajo ocupa lugar y no debe mover el teclado).
    @State private var campoFijado = false
    /// «Otro monto»: se muestra el teclado en lugar del atajo de un toque.
    @State private var otroMonto = false
    /// El fondo del último turno de esta cuenta (o $500 si es la primera vez): lo que abre el botón principal.
    @State private var fondoHabitual: Double
    @State private var hayHabitualGuardado: Bool

    init(caja: TaquillaCaja) {
        self.caja = caja
        let guardado: TaquillaFondoHabitual = TaquillaFondoHabitual()
        self._fondoHabitual = State(initialValue: guardado.leer(usuarioId: caja.usuarioId))
        self._hayHabitualGuardado = State(initialValue: guardado.hayGuardado(usuarioId: caja.usuarioId))
    }

    private var fondo: Double {
        return TaquillaDinero.montoDeTexto(fondoTexto) ?? 0
    }

    /// Con el atajo, el fondo de siempre; con «Otro monto», lo que se escribió.
    private var montoAAbrir: Double {
        return otroMonto ? fondo : fondoHabitual
    }

    private var estado: EstadoApertura {
        estadoDeApertura(abriendo: caja.abriendo, enLinea: enLinea, error: caja.errorAbrir)
    }

    /// Margen entre el teclado y el borde de la hoja.
    private let margen: CGFloat = Esp.m

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            let dosPaneles = Adaptable.dosPaneles(ancho: geo.size.width, alto: geo.size.height)
            let libre = dosPaneles ? geo.size.height - 2 * margen : geo.size.height - altoEncabezado - 2 * margen - Esp.m
            let medido = altoEncabezado > 0 || dosPaneles
            let calculado = medido && !ReglasTeclado.cabe(alto: libre)
            let usarCampo = caja.abriendo ? campoFijado : calculado
            Group {
                if !otroMonto {
                    columnaHabitual
                } else if dosPaneles {
                    paneles(usarCampo: usarCampo, alto: geo.size.height)
                } else {
                    columna(usarCampo: usarCampo, libre: libre)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height, alignment: .top)
            .onChange(of: calculado) { _, nuevo in
                if !caja.abriendo { campoFijado = nuevo }
            }
            .onAppear { campoFijado = calculado }
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        .presentationDetents([.large])
        .taquillaHojaAlta()
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(caja.abriendo)
        .onChange(of: fondoTexto) { _, nuevo in
            if caja.errorAbrir != nil { caja.errorAbrir = nil }
            // Lo que se escribe en el campo pasa por las mismas reglas que el teclado de la caja.
            let limpio: String = filtrarMonto(nuevo)
            if limpio != nuevo { fondoTexto = limpio }
        }
        .onAppear {
            red.iniciar(alCambiar: { (hay: Bool) in enLinea = hay })
        }
        .onDisappear { red.detener() }
        .onPreferenceChange(AltoEncabezadoCajaClave.self) { (alto: CGFloat) in
            if abs(alto - altoEncabezado) > 0.5 { altoEncabezado = alto }
        }
    }

    // MARK: Acomodos

    /// Abrir con un toque: el fondo de siempre en grande, su explicación y el estado. Sin teclado: «Otro monto» lo muestra.
    /// Cabe en cualquier tamaño de letra porque se desplaza.
    private var columnaHabitual: some View {
        ScrollView {
            encabezadoHabitual
                .padding(margen)
                .columnaCentrada(maximo: MedidasEquipo.tecladoMax, alineacion: .top)
        }
    }

    private var encabezadoHabitual: some View {
        let colores: BtColores = piel.bt
        return VStack(alignment: .leading, spacing: compacto ? Esp.s : Esp.m) {
            TaquillaTituloHoja(
                titulo: "Abrir caja",
                tamano: compacto ? 24 : 28,
                textoCancelar: "Ahora no",
                deshabilitado: caja.abriendo,
                identificadorCancelar: "taquilla.abrir-caja.ahora-no",
                identificadorTitulo: "taquilla.abrir-caja.titulo"
            ) {
                cerrar()
            }
            VStack(alignment: .leading, spacing: BtEspacio.s1) {
                Text("Fondo de caja")
                    .v4Rol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text2)
                Text(Formato.moneda(fondoHabitual))
                    .btCifra(compacto ? BtLetra.money : BtLetra.moneyXL)
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text(TaquillaCorteV2.ayudaDelFondoHabitual(hayGuardado: hayHabitualGuardado))
                    .v4Rol(BtLetra.body)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .taqTarjeta(piel, relleno: compacto ? Esp.s + 4 : Esp.m - 4)
            .accessibilityElement(children: .combine)
            avisoDeApertura
        }
    }

    /// Teléfono de pie: encabezado arriba y, debajo, el teclado con el alto que sobra o, si no cabe, el fondo se escribe
    /// en el campo grande del propio encabezado (con el teclado decimal del teléfono).
    @ViewBuilder private func columna(usarCampo: Bool, libre: CGFloat) -> some View {
        if usarCampo {
            ScrollView {
                encabezadoMedido(usarCampo: true)
                    .padding(margen)
                    .columnaCentrada(maximo: MedidasEquipo.tecladoMax, alineacion: .top)
            }
            .scrollDismissesKeyboard(.interactively)
        } else {
            VStack(spacing: Esp.m) {
                encabezadoMedido(usarCampo: false)
                    .columnaCentrada(maximo: MedidasEquipo.tecladoMax, alineacion: .top)
                TaquillaTeclado(texto: $fondoTexto, alturaTecla: ReglasTeclado.alturaDeTecla(alto: libre))
                Spacer(minLength: 0)
            }
            .padding(margen)
        }
    }

    /// Aparato acostado o ventana ancha: encabezado a la izquierda y el teclado completo a la derecha. Si el teclado no
    /// cabe, todo va en una columna con el campo.
    @ViewBuilder private func paneles(usarCampo: Bool, alto: CGFloat) -> some View {
        if usarCampo {
            ScrollView {
                encabezado(usarCampo: true)
                    .padding(.horizontal, margen)
                    .padding(.top, compacto ? Esp.l : margen)
                    .padding(.bottom, margen)
                    .columnaCentrada(maximo: MedidasEquipo.tecladoMax + 2 * margen, alineacion: .top)
            }
            .scrollDismissesKeyboard(.interactively)
        } else {
            HStack(alignment: .center, spacing: Esp.l) {
                ScrollView {
                    encabezado(usarCampo: false)
                        .padding(.horizontal, margen)
                        .padding(.top, compacto ? Esp.l : margen)
                        .padding(.bottom, margen)
                }
                .frame(maxWidth: .infinity)
                TaquillaTeclado(
                    texto: $fondoTexto,
                    alturaTecla: ReglasTeclado.alturaDeTecla(alto: alto - 2 * margen)
                )
                .padding(margen)
                .frame(maxWidth: MedidasEquipo.tecladoMax + 2 * margen)
                .frame(maxHeight: .infinity)
            }
        }
    }

    // MARK: Piezas

    private var compacto: Bool { return claseVertical == .compact }

    /// El encabezado con un medidor del alto que ocupa (solo en el acomodo de pie).
    private func encabezadoMedido(usarCampo: Bool) -> some View {
        encabezado(usarCampo: usarCampo)
            .background(
                GeometryReader { (g: GeometryProxy) in
                    Color.clear.preference(key: AltoEncabezadoCajaClave.self, value: g.size.height)
                }
            )
    }

    /// Título, explicación, el fondo en grande (un solo control), los atajos y el estado.
    private func encabezado(usarCampo: Bool) -> some View {
        VStack(alignment: .leading, spacing: compacto ? Esp.s : Esp.m - 4) {
            VStack(alignment: .leading, spacing: 4) {
                TaquillaTituloHoja(
                    titulo: "Abrir caja",
                    tamano: compacto ? 24 : 28,
                    textoCancelar: "Ahora no",
                    deshabilitado: caja.abriendo,
                    identificadorCancelar: "taquilla.abrir-caja.ahora-no",
                    identificadorTitulo: "taquilla.abrir-caja.titulo"
                ) {
                    cerrar()
                }
                // Sin recortes: el texto completo, aunque ocupe dos o tres renglones.
                Text(compacto ? "Efectivo con el que empiezas. Sin fondo, déjalo en cero." : "Escribe el efectivo con el que empiezas el turno. Si no hay fondo, déjalo en cero.")
                    .font(V4Taq.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            importe(usarCampo: usarCampo)
            atajos
            // El estado va con el encabezado (no en la barra de abajo): así su alto cuenta al medir lo que queda
            // para el teclado y la barra del botón mide siempre lo mismo.
            avisoDeApertura
        }
    }

    /// El fondo en grande. Con el teclado de la caja es solo lectura; si el teclado no cabe, ESTE mismo número es el
    /// campo (teclado decimal del teléfono): un solo control para el fondo, sin duplicar el número (TQ-07). Mide lo
    /// mismo en los dos casos, así el acomodo no se mueve al cambiar.
    private func importe(usarCampo: Bool) -> some View {
        let tamanoCifra: CGFloat = compacto ? 40 : 48
        return VStack(alignment: .leading, spacing: 2) {
            Text("Fondo de caja")
                .font(V4Taq.cuerpoSemi)
                .foregroundStyle(piel.tintaSuave)
            if usarCampo {
                HStack(spacing: 2) {
                    Text("$")
                        .font(V4Taq.cifra(tamanoCifra))
                        .foregroundStyle(piel.tintaSuave)
                        .accessibilityHidden(true)
                    // TQ6-05: el «0» de ejemplo con el color de marcador legible (7:1 en el quiosco), no el gris del sistema.
                    TextField("0", text: $fondoTexto, prompt: Text("0").foregroundStyle(piel.marcadorCampo))
                        .font(V4Taq.cifra(tamanoCifra))
                        .foregroundStyle(piel.tinta)
                        .keyboardType(.decimalPad)
                        .autocorrectionDisabled()
                        .accessibilityLabel("Fondo de caja en pesos")
                        .accessibilityIdentifier("taquilla.abrir-caja.fondo")
                }
            } else {
                Text(TaquillaDinero.montoTecleado(fondoTexto))
                    .font(V4Taq.cifra(tamanoCifra))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .accessibilityLabel("Fondo de caja: \(Formato.moneda(fondo))")
            }
        }
        .taqTarjeta(piel, relleno: compacto ? Esp.s + 4 : Esp.m - 4)
    }

    /// Los fondos que más se usan, a un toque: $0, $500 y $1,000.
    private var atajos: some View {
        // TQ7-01: con letra grande o de accesibilidad los tres atajos van uno bajo otro, a todo el ancho: «$1,000» ya no se
        // parte a media cifra en una ficha de 100 pt.
        let enColumna: Bool = TaquillaFichas.atajosEnColumna(escala: Adaptable.escalaDeLetra(tamanoLetra))
        let disposicion: AnyLayout = enColumna
            ? AnyLayout(VStackLayout(alignment: .center, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 8))
        return disposicion {
            ForEach(Self.fondosRapidos, id: \.self) { monto in
                TaquillaFicha(titulo: TaquillaDinero.billete(monto), activa: abs(fondo - monto) < 0.004, alto: compacto ? 52 : 64) {
                    fondoTexto = monto == 0 ? "0" : TaquillaDinero.textoDeMonto(monto)
                }
            }
        }
    }

    /// Atajos del fondo de caja (los mismos que en Android).
    static let fondosRapidos: [Double] = [0, 500, 1000]

    // MARK: Barra fija de abajo

    private var textoDelBoton: String {
        switch estado {
        case .sinSenal: return TextosApertura.botonSinSenal
        case .error: return TextosApertura.botonReintentar
        case .listo, .abriendo:
            return otroMonto ? TextosApertura.botonListo : TaquillaCorteV2.textoAbrirConHabitual(fondoHabitual)
        }
    }

    /// Lo que lee VoiceOver (y la prueba de interfaz): con el atajo no repite «$500», así no se confunde con la tecla.
    private var etiquetaDelBoton: String {
        switch estado {
        case .sinSenal, .error: return textoDelBoton
        case .listo, .abriendo:
            return otroMonto ? TextosApertura.botonListo : TaquillaCorteV2.etiquetaAbrirConHabitual(fondoHabitual)
        }
    }

    private func elegirOtroMonto() {
        fondoTexto = ""
        otroMonto = true
    }

    private var barra: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            TaqBotonPrincipal(
                titulo: textoDelBoton,
                icono: estado == .sinSenal ? "wifi.slash" : "lock.open.fill",
                cargando: caja.abriendo,
                alto: compacto ? 56 : 64,
                tamano: 19
            ) {
                abrir()
            }
            .disabled(estado == .sinSenal)
            .accessibilityLabel(etiquetaDelBoton)
            .accessibilityIdentifier("taquilla.abrir-caja.abrir")
            if !otroMonto {
                TaquillaEntregarBoton(titulo: TaquillaCorteV2.textoOtroMonto, tipo: .tonal, alto: 56) {
                    elegirOtroMonto()
                }
                .disabled(caja.abriendo)
                .accessibilityIdentifier("taquilla.abrir-caja.otro-monto")
            }
        }
        .letraAcotada()
    }

    /// Una línea de estado sobre el botón: ícono (o progreso) y texto en la tinta normal; el color solo acompaña.
    @ViewBuilder private var avisoDeApertura: some View {
        switch estado {
        case .abriendo:
            filaDeAviso(TextosApertura.abriendo, color: piel.acento, icono: nil)
        case .sinSenal:
            filaDeAviso(TextosApertura.sinSenal, color: piel.aviso, icono: "wifi.slash")
        case .error:
            if let error = caja.errorAbrir {
                filaDeAviso(error, color: piel.peligro, icono: "exclamationmark.octagon.fill")
            }
        case .listo:
            EmptyView()
        }
    }

    private func filaDeAviso(_ texto: String, color: Color, icono: String?) -> some View {
        HStack(spacing: 10) {
            if let icono {
                Image(systemName: icono)
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(color)
                    .accessibilityHidden(true)
            } else {
                ProgressView().tint(color)
            }
            Text(texto)
                .font(V4Taq.cuerpo)
                .foregroundStyle(piel.tinta)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(color.opacity(0.16), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(color.opacity(0.6), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }

    private func abrir() {
        let monto = montoAAbrir
        let usuario: String? = caja.usuarioId
        Task {
            let listo = await caja.abrirCaja(fondo: monto)
            if listo {
                // El próximo turno de esta cuenta abre con un toque con este mismo fondo.
                TaquillaFondoHabitual().guardar(monto, usuarioId: usuario)
                Haptica.exito()
                cerrar()
            }
        }
    }
}
