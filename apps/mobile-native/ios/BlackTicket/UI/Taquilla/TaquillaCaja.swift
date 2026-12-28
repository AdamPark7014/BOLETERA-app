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
    /// La hoja de cobro está en pantalla: la pantalla de devolver espera a que se cierre (no se presentan dos a la vez).
    var hojaDeCobroAbierta = false

    /// Cobros de tarjeta o mixto sin terminar (25-12-2026): el abierto ocupa la caja; las anotadas esperan señal. Se guardan en
    /// el teléfono.
    private(set) var cobroEnTerminal: CobroEnTerminal?
    private(set) var cobrosAnotados: [CobroEnTerminal] = []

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

    /// Quién está dentro de la app ahora mismo (lo da la raíz; sin eso, la cuenta configurada).
    @ObservationIgnored private var cuentaActual: (@MainActor () -> String?)? = nil

    /// ¿Sigue dentro la cuenta de esta caja? Lo que quedó a medias de otra no se manda con la sesión nueva.
    var sesionPropia: Bool {
        guard let cuentaActual else { return true }
        return cuentaActual() == usuarioId
    }

    /// `marca`: la `generacion` con la que empezó la tarea.
    func sesionVigente(_ marca: Int) -> Bool {
        return marca == generacion && sesionPropia
    }

    private struct CajaDeOtraSesion: Error {}

    /// La cuenta (y su turno) con la que se mandó algo: lo que conteste el API se guarda en SU lista, no en la de quien entre después.
    struct Dueno {
        let usuarioId: String
        let organizacionId: String?
        let sessionId: String?
    }

    private var duenoActual: Dueno? {
        return usuarioId.map { Dueno(usuarioId: $0, organizacionId: organizacionId, sessionId: turno?.sessionId) }
    }

    /// ¿Esa lista es la que está en pantalla? `nil` = la de ahora.
    private func esLaDeDentro(_ d: Dueno?) -> Bool {
        return d == nil || (d?.usuarioId == usuarioId && d?.organizacionId == organizacionId)
    }

    /// Se llama al entrar y cada vez que cambia la cuenta. Si no hay turno guardado, ofrece abrir la caja una vez.
    func configurar(usuario: Usuario?, api: ApiClient, cuentaActual: (@MainActor () -> String?)? = nil) {
        servicio = TaquillaServicio(api: api)
        if let cuentaActual { self.cuentaActual = cuentaActual }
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
                devoluciones = almacen.devoluciones.lista(usuarioId: uid, organizacionId: nuevaOrganizacion)
                cola = almacenCola.leer(usuarioId: uid)
                refrescarCobros()
            } else {
                incidentes = []
                devoluciones = []
                cola = TaquillaCola()
                cobroEnTerminal = nil
                cobrosAnotados = []
            }
            ventasDelServidor = []
            pinExigido = []
            delCajonExigido = []
            sinRuta = []
            avisoDeDevolucion = nil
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
    var devolucionActual: TaquillaDevolucion? { return devoluciones.first(where: { $0.porHacer }) }

    /// Guarda la devolución (la que ya está anotada no se pisa). Se queda para el Corte aunque ya se haya devuelto.
    /// `false` = no quedó en el teléfono: no se borra nada de lo que la sustituye.
    @discardableResult
    func registrarDevolucion(_ devolucion: TaquillaDevolucion, de dueno: Dueno? = nil) -> Bool {
        return guardarDevoluciones(de: dueno) { TaquillaDevoluciones.agregar(devolucion, a: $0) }
    }

    /// «Ya lo devolví» / «Marcar devuelto»: una sola escritura confirmada. Queda marcada con su referencia (no se borra: sale en
    /// el Corte). `referenciaTerminal` y `motivo` completan un cobro que no traía referencia; `porAvisar`: el servidor todavía
    /// no lo sabe. `false` = no quedó en el teléfono.
    @discardableResult
    func resolverDevolucion(
        id: String, referencia: String? = nil, referenciaTerminal: String? = nil, motivo: String? = nil, porAvisar: Bool = false,
        de dueno: Dueno? = nil
    ) -> Bool {
        func limpio(_ t: String?) -> String? {
            let l = (t ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return l.isEmpty ? nil : l
        }
        let sesion: String? = (dueno ?? duenoActual)?.sessionId
        return cambiarDevolucion(id: id, de: dueno) { (d: inout TaquillaDevolucion) in
            if d.devuelto != nil { return }
            let deLaDevolucion: String? = limpio(referencia)
            let delCobro: String? = limpio(d.referencia) ?? limpio(referenciaTerminal)
            if let m = limpio(motivo), delCobro == nil || deLaDevolucion == nil {
                let porque: String = CobroConTerminal.sinPuntoFinal(m)
                let nota: String = delCobro == nil ? "Sin referencia: \(porque)." : "\(porque)."
                d.motivo = [d.motivo, nota].compactMap { $0 }.joined(separator: " ")
            }
            d.referencia = delCobro
            d.devuelto = Formato.iso(Date())
            d.referenciaDevolucion = deLaDevolucion
            if porAvisar {
                d.porAvisar = true
                if d.devueltaEnTurno == nil { d.devueltaEnTurno = sesion }
            }
        }
    }

    /// «Lo resuelve el gerente»: la caja sigue vendiendo y el caso queda en el Corte.
    func dejarAlGerente(id: String) {
        cambiarDevolucion(id: id) { $0.paraGerente = true }
    }

    /// Desde el Corte: anotar la devolución de un caso que se había dejado al gerente.
    func retomarDevolucion(id: String) {
        cambiarDevolucion(id: id) { $0.paraGerente = false }
    }

    /// Por id y sobre lo que hay en el teléfono (otra sesión pudo escribir). `false` = no quedó guardado.
    @discardableResult
    private func cambiarDevolucion(id: String, de dueno: Dueno? = nil, como: (inout TaquillaDevolucion) -> Void) -> Bool {
        var esta: Bool = false
        let bien: Bool = guardarDevoluciones(de: dueno) {
            let salida: [TaquillaDevolucion] = TaquillaDevoluciones.cambiar(id: id, en: $0, como: como)
            esta = salida.contains { $0.id == id }
            return salida
        }
        return bien && esta
    }

    // MARK: Cobros de terminal sin terminar

    /// Las ventas del turno según el servidor (`GET taquilla/ventas`).
    private(set) var ventasDelServidor: [VentaDeCaja] = []

    private var cobrosGuardados: CobrosEnTerminal {
        return CobrosEnTerminal(almacen: almacen.cobros, organizacionId: organizacionId ?? "")
    }

    func refrescarCobros() {
        let guardados = cobrosGuardados
        cobroEnTerminal = guardados.abierto()
        cobrosAnotados = guardados.anotados()
    }

    /// `false` = no quedó en disco (nunca se sigue sin guardar).
    @discardableResult
    func guardarCobro(_ cobro: CobroEnTerminal) -> Bool {
        let bien = cobrosGuardados.guardar(cobro)
        refrescarCobros()
        return bien
    }

    @discardableResult
    func quitarCobro(_ clientSaleId: String) -> Bool {
        let bien = cobrosGuardados.quitar(clientSaleId)
        refrescarCobros()
        return bien
    }

    /// Lo que el corte todavía no conoce: cobrados sin registrar. Con ellos (o con cobrados sin boleto) cerrar pide el PIN.
    var cobradosSinRegistrar: [CobroEnTerminal] {
        var lista: [CobroEnTerminal] = cobrosAnotados
        if let abierto = cobroEnTerminal, abierto.paso == .cobrada { lista.insert(abierto, at: 0) }
        return lista
    }

    var casosSinReportar: [TaquillaDevolucion] { return CobroConTerminal.casosPorReportar(devoluciones) }

    /// Las que el servidor tiene sin registrar y este teléfono no guarda.
    var sinRegistrarSoloEnServidor: [VentaDeCaja] {
        var locales = Set(cobradosSinRegistrar.map { $0.clientSaleId })
        locales.formUnion(devoluciones.compactMap { $0.clientSaleId })
        if let c = cobroEnTerminal { locales.insert(c.clientSaleId) }
        locales.formUnion(cola.ventas.map { $0.clientSaleId })
        return ventasDelServidor.filter { $0.estado == .sinRegistrar && !locales.contains($0.clientSaleId) }
    }

    /// Lo de otro cajero en otro turno no lo reporta este corte.
    var casosDeEsteCorte: [TaquillaDevolucion] {
        return casosSinReportar.filter {
            $0.sessionId == turno?.sessionId || ($0.cajeroId ?? "").isEmpty || $0.cajeroId == usuarioId
        }
    }

    /// Cuántos cobros quedarían anotados si se cierra ahora.
    var sinRegistrarAlCerrar: Int {
        return cobrosPorReportar.count + casosDeEsteCorte.count + sinRegistrarSoloEnServidor.count
    }

    /// Los que este corte todavía no recibe: ni reportados antes ni ya registrados en el servidor.
    var cobrosPorReportar: [CobroEnTerminal] {
        let registradas = Set(ventasDelServidor.filter { $0.estado == .registrada }.map { $0.clientSaleId })
        // Lo de otro cajero en otro turno no lo reporta este corte: lo suyo sigue pidiéndole su PIN.
        return cobradosSinRegistrar.filter {
            $0.reportada != true && !registradas.contains($0.clientSaleId)
                && ($0.sessionId == turno?.sessionId || $0.cajeroId.isEmpty || $0.cajeroId == usuarioId)
        }
    }

    /// El corte ya los recibió. Las ventas sin registrar se siguen enviando: lo que pase con ellas lo dice el servidor.
    func anotarEnElCorte(cobrados: [CobroEnTerminal], casos: [TaquillaDevolucion]) {
        for c in cobrados {
            // Solo lo que sigue guardado: lo que se registró mientras cerraba no vuelve.
            guard var anotada: CobroEnTerminal = cobroGuardado(c.clientSaleId) else { continue }
            anotada.paso = .anotada
            anotada.reportada = true
            guardarCobro(anotada)
        }
        for d in casos {
            cambiarDevolucion(id: d.id) { $0.reportada = true }
        }
    }

    func cobroGuardado(_ clientSaleId: String) -> CobroEnTerminal? {
        if let c = cobroEnTerminal, c.clientSaleId == clientSaleId { return c }
        return cobrosAnotados.first { $0.clientSaleId == clientSaleId }
    }

    // MARK: La venta de caja en el servidor

    /// ¿El servidor tiene que enterarse de esta devolución?
    func devolucionPideServidor(_ d: TaquillaDevolucion) -> Bool {
        guard let id = d.clientSaleId else { return false }
        if d.enTerminal || d.origen == .servidor { return true }
        return ventasDelServidor.contains { $0.clientSaleId == id && $0.estado != .registrada && $0.estado != .devuelta }
    }

    /// Devoluciones para las que el servidor pidió PIN (403).
    private(set) var pinExigido: Set<String> = []
    /// Devoluciones para las que el servidor exigió decir cómo se devuelve.
    private(set) var delCajonExigido: Set<String> = []
    /// El servidor no tiene la ruta: no se reintentan solas en esta sesión.
    @ObservationIgnored private var sinRuta: Set<String> = []
    /// Lo que pasó al anotar o avisar una devolución.
    private(set) var avisoDeDevolucion: String?
    /// Mientras se manda una devolución no se manda otra ni se cree una lectura vieja.
    @ObservationIgnored private var enviandoDevolucion = false

    func descartarAvisoDeDevolucion() {
        avisoDeDevolucion = nil
    }

    func avisarDe(_ texto: String) {
        var lineas: [String] = (avisoDeDevolucion ?? "").split(separator: "\n").map { String($0) }
        if !lineas.contains(texto) { lineas.append(texto) }
        avisoDeDevolucion = lineas.joined(separator: "\n")
    }

    /// Con señal, «Registrar devolución» pide motivo y PIN de gerente. Sin señal se registra después.
    func pidePinAlDevolver(_ d: TaquillaDevolucion, referencia: String, delCajon: Bool? = nil) -> Bool {
        return devolucionPideServidor(d) && !sinSenal && !esDeUnToque(d)
    }

    /// Devolver de un toque el efectivo de una venta rechazada: la cobró este cajero en esta caja y turno, toda en efectivo y
    /// completa. Que no haya orden ni boletos lo comprueba el API; si algo falta pide el PIN.
    func esDeUnToque(_ d: TaquillaDevolucion) -> Bool {
        return devolucionPideServidor(d) && !pinExigido.contains(d.id) && !d.id.hasPrefix("resto-")
            && d.montoPorConfirmar != true && !d.seReparteAMano && d.efectivo > 0.004 && d.tarjeta <= 0.004
            && d.cajeroId == usuarioId && !(d.terminalId ?? "").isEmpty && d.terminalId == terminal?.id
            && d.sessionId != nil && d.sessionId == turno?.sessionId
    }

    /// Sin señal y sin ser una tarjeta propia con referencia: queda hasta que la registre el gerente.
    func avisoSinSenalAlDevolver(_ d: TaquillaDevolucion, referencia: String, delCajon: Bool?) -> String? {
        let queda: Bool = sinSenal && pidePinSegunElApi(d, referencia: referencia, delCajon: delCajon)
        return queda ? CobroConTerminal.quedaPorRegistrar : nil
    }

    /// ¿El API la registra sin PIN? Solo tarjeta con referencia, que no sale del cajón, de quien cobró en su caja y turno.
    private func pidePinSegunElApi(_ d: TaquillaDevolucion, referencia: String, delCajon: Bool?) -> Bool {
        if !devolucionPideServidor(d) { return false }
        // Lo que sale en efectivo del cajón siempre lo autoriza el gerente.
        if pinExigido.contains(d.id) || delCajon == true { return true }
        let fila: VentaDeCaja? = ventasDelServidor.first(where: { $0.clientSaleId == d.clientSaleId })
        if let f = fila, f.forma != "CARD" { return true }
        // Sin PIN solo devuelve quien cobró, en su caja y con ese turno.
        let cajero: String? = fila?.cajeroId ?? d.cajeroId
        let cajaDeLaVenta: String? = fila?.terminalId ?? d.terminalId
        let suTurno: String? = fila?.sessionId ?? d.sessionId
        if let c = cajero, c != usuarioId { return true }
        if let t = cajaDeLaVenta, t != terminal?.id { return true }
        if let s = suTurno, s != turno?.sessionId { return true }
        return CobroConTerminal.pidePinAlDevolver(d, referencia: referencia)
    }

    /// «Registrar devolución»: el API la deja devuelta. Sin señal queda marcada como entregada y se sube al volver; la que no es
    /// de tarjeta propia con referencia la registra después el gerente (el PIN nunca se guarda). Devuelve por qué no se pudo;
    /// `nil` = marcada.
    func devolver(
        id: String, referencia: String, referenciaTerminal: String, motivo: String, pin: String, delCajon: Bool? = nil,
        montoTecleado: Double? = nil, reparto: (efectivo: Double, tarjeta: Double)? = nil
    ) async -> String? {
        guard !enviandoDevolucion, let d = devoluciones.first(where: { $0.id == id }), d.devuelto == nil else { return nil }
        enviandoDevolucion = true
        defer { enviandoDevolucion = false }
        let marca: Int = generacion
        let dueno: Dueno? = duenoActual
        // En efectivo del cajón no hay operación en la terminal que referenciar.
        let ref: String = delCajon == true ? "" : referencia.trimmingCharacters(in: .whitespacesAndNewlines)
        let porque: String = motivo.trimmingCharacters(in: .whitespacesAndNewlines)
        let clave: String = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        var avisarDespues = false
        var mandada: TaquillaDevolucion? = nil
        var respuesta: RespuestaDevolucion? = nil
        /// Sin PIN: con terminal, la referencia o el motivo; del cajón, el motivo.
        func falta() -> String? {
            if d.puedeMarcarDevuelta(
                referencia: ref, referenciaTerminal: referenciaTerminal, motivo: porque, pin: "", pidePin: false, delCajon: delCajon
            ) { return nil }
            return d.devueltaALaTarjeta(delCajon: delCajon ?? d.delCajon)
                ? CobroConTerminal.faltaReferenciaOMotivo : CobroConTerminal.faltaElMotivo
        }
        if d.clientSaleId == nil || !devolucionPideServidor(d) {
            if let falto = falta() { return falto }
        } else if let servicio = self.servicio {
            let pregunta: Bool = preguntaComoSeDevuelve(d)
            if pregunta && delCajon == nil { return CobroConTerminal.diComoSeDevuelve }
            if d.montoPorConfirmar == true && !d.seReparteAMano && montoTecleado == nil { return CobroConTerminal.escribeElMonto }
            let total: Double? = d.montoPorConfirmar == true ? nil : (d.montoDeLaVenta ?? d.monto)
            if d.seReparteAMano && !CobroConTerminal.repartoCuadra(reparto?.efectivo, reparto?.tarjeta, total: total) {
                if let t = total { return CobroConTerminal.tienenQueSumar(Formato.moneda(t)) }
                return CobroConTerminal.escribeElReparto
            }
            let pidePin: Bool = pidePinAlDevolver(d, referencia: ref, delCajon: delCajon)
            if pidePin && (porque.isEmpty || clave.isEmpty) { return CobroConTerminal.pidePinParaDevolver }
            if !pidePin && !esDeUnToque(d), let falto = falta() { return falto }
            guard let lista = prepararEnvio(
                id: id, delCajon: pregunta ? delCajon : nil, montoTecleado: d.montoPorConfirmar == true ? montoTecleado : nil,
                reparto: d.seReparteAMano ? reparto : nil
            ) else { return CobroConTerminal.noSeGuardoLaDevolucion }
            mandada = lista
            // Sin señal: el dinero ya se entregó y queda por registrar.
            if sinSenal {
                guard resolverDevolucion(
                    id: id, referencia: ref, referenciaTerminal: referenciaTerminal, motivo: porque, porAvisar: true
                ) else { return CobroConTerminal.noSeGuardoLaDevolucion }
                if pidePinSegunElApi(lista, referencia: ref, delCajon: delCajon) { avisarDe(CobroConTerminal.quedaPorRegistrar) }
                return nil
            }
            // Con el reparto escrito a mano, lo que falta de cada forma lo dice el API antes de asentar nada.
            if lista.repartidaAMano {
                let fila: VentaDeCaja? = await repartoDelApi(lista, pin: pidePin ? clave : "", con: servicio)
                if !sesionVigente(marca) { return nil }
                if let queda = fila?.porDevolver, let enEfectivo = fila?.porDevolverEfectivo,
                   let aTarjeta = fila?.porDevolverTarjeta,
                   abs(enEfectivo - (lista.cobroEfectivo ?? 0)) > 0.004 || abs(aTarjeta - (lista.cobroTarjeta ?? 0)) > 0.004 {
                    cambiarDevolucion(id: id) { $0 = $0.conReparto(queda, enEfectivo: enEfectivo, conTarjeta: aTarjeta) }
                    return CobroConTerminal.porDevolverAsi(Formato.moneda(enEfectivo), Formato.moneda(aTarjeta))
                }
            }
            var asentadas = 0
            do {
                respuesta = try await enviarDevolucion(
                    lista, referencia: ref, motivo: porque, pin: pidePin ? clave : "", con: servicio, marca: marca,
                    asentadas: &asentadas
                )
            } catch {
                let api: ApiError? = error as? ApiError
                let codigo: String = api.map { CobroConTerminal.codigoDe($0) } ?? ""
                var mensaje: String? = nil
                if !sesionVigente(marca) {
                    // Cambió la cuenta a media entrega: lo pasajero queda anotado en la lista de quien cobró.
                    if !CobroConTerminal.esPasajero(error) { return nil }
                    avisarDespues = true
                // El servidor no tiene la ruta: la venta se queda en la lista.
                } else if api?.codigo == 404 {
                    mensaje = CobroConTerminal.noSePuedeDesdeAqui
                } else if api?.codigo == 429 {
                    mensaje = CobroConTerminal.demasiadosIntentos
                } else if CobroConTerminal.esPasajero(error) {
                    avisarDespues = true
                } else if codigo == CobroConTerminal.codigoRepartoRequerido || codigo == CobroConTerminal.codigoRepartoNoCuadra {
                    cambiarDevolucion(id: id) {
                        $0.mixtoSinReparto = true
                        $0.cobroEfectivo = nil
                        $0.cobroTarjeta = nil
                    }
                    mensaje = CobroConTerminal.escribeElReparto
                } else if codigo == CobroConTerminal.codigoFaltaDelCajon {
                    delCajonExigido.insert(id)
                    mensaje = CobroConTerminal.diComoSeDevuelve
                } else if !pidePin && (api?.codigo == 403 || codigo == CobroConTerminal.codigoPinGerente
                    || codigo == CobroConTerminal.codigoTurnoCerrado
                    || codigo == CobroConTerminal.codigoPinRequerido || codigo == CobroConTerminal.codigoMotivoRequerido) {
                    // El API pide PIN (o el motivo) aunque aquí no parecía: se enseñan los campos.
                    pinExigido.insert(id)
                    mensaje = CobroConTerminal.servidorPidePin
                } else if codigo == CobroConTerminal.codigoDistinta {
                    paraElGerentePorRechazo(id, porQue: CobroConTerminal.yaAnotadaDistinta)
                    mensaje = CobroConTerminal.yaAnotadaDistinta
                } else if codigo == CobroConTerminal.codigoTransicion {
                    registradaEnServidor(id, porQue: CobroConTerminal.registradaNoDevuelvas)
                    avisarDe(CobroConTerminal.registradaNoDevuelvas)
                    mensaje = CobroConTerminal.registradaNoDevuelvas
                } else if codigo == CobroConTerminal.codigoReembolso {
                    mensaje = CobroConTerminal.panelDevolviendo
                } else if codigo == CobroConTerminal.codigoSubiendo {
                    mensaje = CobroConTerminal.seEstaSubiendo
                } else if CobroConTerminal.codigoFinal(error) != CobroConTerminal.codigoDevuelta {
                    mensaje = TaquillaErrores.aviso(error, porOmision: "No se pudo anotar la devolución.")
                }
                if let dicho = mensaje {
                    // Rechazo sin nada anotado: la cifra puede volver a cambiar y se lee otra vez la venta.
                    if asentadas == 0 && !CobroConTerminal.esPasajero(error)
                        && codigo != CobroConTerminal.codigoDistinta && codigo != CobroConTerminal.codigoTransicion {
                        cambiarDevolucion(id: id) { $0.enviada = nil }
                        enviandoDevolucion = false
                        await revisarDevolucion(id: id)
                    }
                    return dicho
                }
            }
        }
        guard resolverDevolucion(
            id: id, referencia: ref, referenciaTerminal: referenciaTerminal, motivo: porque, porAvisar: avisarDespues, de: dueno
        ) else { return CobroConTerminal.noSeGuardoLaDevolucion }
        if avisarDespues, sesionVigente(marca), let lista = mandada, pidePinSegunElApi(lista, referencia: ref, delCajon: delCajon) {
            avisarDe(CobroConTerminal.quedaPorRegistrar)
        }
        if let r = respuesta, let lista = mandada { trasDevolver(lista, r, paraElGerente: false, de: dueno) }
        return nil
    }

    /// Con tarjeta o mixto hay que decir si lo de tarjeta vuelve a la tarjeta o sale en efectivo del cajón.
    func preguntaComoSeDevuelve(_ d: TaquillaDevolucion) -> Bool {
        if !devolucionPideServidor(d) { return false }
        if delCajonExigido.contains(d.id) || d.seReparteAMano { return true }
        // De una mixta a la que solo le queda el efectivo no hay nada que preguntar.
        if d.montoPorConfirmar != true && d.efectivo > 0.004 && d.tarjeta <= 0.004 { return false }
        let forma: String = ventasDelServidor.first(where: { $0.clientSaleId == d.clientSaleId })?.forma
            ?? CobroConTerminal.formaDeDevolucion(d)
        return forma != "CASH"
    }

    /// Antes de mandar: las llaves y la respuesta del cajero quedan en el teléfono.
    private func prepararEnvio(
        id: String, delCajon: Bool?, montoTecleado: Double?, reparto: (efectivo: Double, tarjeta: Double)? = nil
    ) -> TaquillaDevolucion? {
        let guardada: Bool = guardarDevoluciones {
            TaquillaDevoluciones.prepararEnvio(
                id: id, en: $0, delCajon: delCajon, montoTecleado: montoTecleado, reparto: reparto
            )
        }
        // Sin las llaves en el teléfono no se manda nada: un reintento sería otra devolución.
        return guardada ? devoluciones.first(where: { $0.id == id }) : nil
    }

    /// Manda la devolución (dos, si es mixta): lo que salió del cajón es la suma y lo que falta, lo que diga la última.
    private func enviarDevolucion(
        _ d: TaquillaDevolucion, referencia: String, motivo: String, pin: String, con servicio: TaquillaServicio,
        marca: Int, asentadas: inout Int, sinRed: Bool = false
    ) async throws -> RespuestaDevolucion {
        let venta: String = d.clientSaleId ?? ""
        var salio: Double? = nil
        var ultima = RespuestaDevolucion()
        let cuerpos = CobroConTerminal.cuerposDevolver(
            d, terminalId: terminal?.id ?? "", referencia: referencia, motivo: motivo, pin: pin, sinConexion: sinRed
        )
        if !sesionVigente(marca) { throw CajaDeOtraSesion() }
        if cuerpos.count > 1 { await asegurarAnotada(d, pin: pin, con: servicio) }
        for (i, original) in cuerpos.enumerated() {
            var cuerpo: [String: Any] = original
            // La parte de tarjeta de un reparto escrito a mano toma lo que el API dice que queda.
            if i > 0 && d.repartidaAMano, let queda = ultima.porDevolverTarjeta ?? ultima.porDevolver {
                if queda <= 0.004 { break }
                cuerpo["monto"] = queda
            }
            // Con la sesión de otro no se manda nada.
            if !sesionVigente(marca) { throw CajaDeOtraSesion() }
            ultima = try await servicio.devolverVenta(clientSaleId: venta, cuerpo: cuerpo)
            asentadas += 1
            if let s = ultima.montoDelCajon { salio = (salio ?? 0) + s }
        }
        ultima.montoDelCajon = salio.map { TaquillaDinero.redondear2($0) }
        return ultima
    }

    /// Anota la venta con las partes escritas (o la consulta) para saber cuánto falta de cada forma; `nil` si el API no lo dice.
    private func repartoDelApi(_ d: TaquillaDevolucion, pin: String, con servicio: TaquillaServicio) async -> VentaDeCaja? {
        guard let venta = d.clientSaleId, let caja = terminal?.id else { return nil }
        if let cuerpo = CobroConTerminal.cuerpoAnotarDevolucion(d, terminalId: caja, pin: pin) {
            let anotada: VentaDeCaja? = try? await servicio.anotarVenta(clientSaleId: venta, cuerpo: cuerpo)
            if anotada?.repartoConocido == true { return anotada }
        }
        let leida: VentaDeCaja? = try? await servicio.ventaDeCaja(clientSaleId: venta, terminalId: caja)
        return leida?.repartoConocido == true ? leida : nil
    }

    /// Para devolver por partes el API tiene que conocer la venta: si no está en la lista, se anota antes.
    private func asegurarAnotada(_ d: TaquillaDevolucion, pin: String, con servicio: TaquillaServicio) async {
        guard let venta = d.clientSaleId, !ventasDelServidor.contains(where: { $0.clientSaleId == venta }),
              let cuerpo = CobroConTerminal.cuerpoAnotarDevolucion(d, terminalId: terminal?.id ?? "", pin: pin) else { return }
        // Ya estaba anotada o no se pudo: lo dice `devolver`.
        try? await servicio.anotarVenta(clientSaleId: venta, cuerpo: cuerpo)
    }

    /// Lo que contestó el servidor: cuánto salió del cajón y, si todavía falta dinero, queda como devolución nueva.
    private func trasDevolver(_ d: TaquillaDevolucion, _ r: RespuestaDevolucion, paraElGerente: Bool, de dueno: Dueno?) {
        let visible: Bool = esLaDeDentro(dueno)
        if d.montoPorConfirmar == true, let tecleado = d.montoTecleado {
            cambiarDevolucion(id: d.id, de: dueno) { $0 = $0.conCifra(tecleado) }
        }
        let sinRegistrar: Double? = r.porRegistrar.flatMap { $0 > 0.004 ? $0 : nil }
        if let importe = sinRegistrar { porRegistrarEnServidor(d.id, importe, de: dueno) }
        // Lo que queda por registrar no lleva asiento: no se dice que no salió del cajón.
        if let salio = r.montoDelCajon, sinRegistrar == nil {
            cambiarDevolucion(id: d.id, de: dueno) { $0.montoDelCajon = salio }
            // El servidor no asentó nada del cajón cuando aquí sí salía efectivo: alguien ya la había devuelto.
            let salia: Bool = d.delCajon == true || d.efectivo > 0.004 || CobroConTerminal.formaDeDevolucion(d) == "CASH"
            if visible && salio > 0.004 {
                avisarDe(CobroConTerminal.salioDelCajon(Formato.moneda(salio)))
            } else if visible && salia {
                avisarDe(CobroConTerminal.sinAsentar)
            }
        }
        if visible, let pendiente = r.porDevolver {
            ventasDelServidor = ventasDelServidor.map { (fila: VentaDeCaja) -> VentaDeCaja in
                var salida = fila
                if salida.clientSaleId == d.clientSaleId { salida.porDevolver = pendiente }
                return salida
            }
        }
        if let falta = r.porDevolver, falta > 0.004 {
            var nueva = d.resto(falta, ahora: Formato.iso(Date()))
            if let enEfectivo = r.porDevolverEfectivo, let conTarjeta = r.porDevolverTarjeta {
                nueva = nueva.conReparto(falta, enEfectivo: enEfectivo, conTarjeta: conTarjeta)
            }
            if paraElGerente { nueva.paraGerente = true }
            // El resto es de quien mandó la petición.
            nueva.cajeroId = nueva.cajeroId ?? dueno?.usuarioId
            if !registrarDevolucion(nueva, de: dueno) && visible { avisarDe(CobroConTerminal.noSeGuardoLaDevolucion) }
        }
    }

    /// El servidor la rechazó sin remedio desde aquí: no se reintenta y queda en el Corte.
    private func paraElGerentePorRechazo(_ id: String, porQue: String) {
        cambiarDevolucion(id: id) {
            $0.paraGerente = true
            $0.porAvisar = nil
            $0.motivo = porQue
        }
        avisarDe(porQue)
    }

    /// El servidor dice que la venta sí quedó registrada: nadie devuelve; queda dicho en el Corte.
    private func registradaEnServidor(_ id: String, porQue: String) {
        cambiarDevolucion(id: id) {
            $0.paraGerente = true
            $0.reportada = true
            $0.porAvisar = nil
            $0.motivo = porQue
        }
    }

    private func porRegistrarEnServidor(_ id: String, _ importe: Double, de dueno: Dueno? = nil) {
        cambiarDevolucion(id: id, de: dueno) {
            $0.porAvisar = nil
            $0.porRegistrar = importe
        }
    }

    /// El gerente ya registró lo de esa venta.
    private func registradaPorGerente(_ clientSaleId: String) {
        let ids: [String] = devoluciones
            .filter { $0.clientSaleId == clientSaleId && ($0.porRegistrar != nil || $0.porAvisar == true) }
            .map { $0.id }
        for id in ids {
            cambiarDevolucion(id: id) {
                $0.porAvisar = nil
                $0.porRegistrar = nil
            }
        }
    }

    /// Marcadas sin señal que se pueden subir solas: las suyas, en su caja y con la ruta en el API.
    private func avisaSinPin(_ d: TaquillaDevolucion) -> Bool {
        return d.porAvisar == true && d.rechazada != true && !sinRuta.contains(d.id) && !pinExigido.contains(d.id)
            && (d.cajeroId == nil || d.cajeroId == usuarioId)
            && ((d.terminalId ?? "").isEmpty || d.terminalId == terminal?.id)
    }

    var hayDevolucionesPorAvisar: Bool { return devoluciones.contains { avisaSinPin($0) } }

    /// Las devoluciones marcadas sin señal (tarjeta con referencia): se le avisan al servidor.
    func avisarDevoluciones() async {
        guard let servicio = self.servicio, sesionPropia else { return }
        let marca: Int = generacion
        let dueno: Dueno? = duenoActual
        for d in devoluciones.filter({ avisaSinPin($0) }) {
            if !sesionVigente(marca) { return }
            if d.clientSaleId == nil { continue }
            guard let lista = prepararEnvio(id: d.id, delCajon: d.delCajon, montoTecleado: d.montoTecleado) else {
                avisarDe(CobroConTerminal.noSeGuardoLaDevolucion)
                continue
            }
            var asentadas = 0
            do {
                let r = try await enviarDevolucion(
                    lista, referencia: lista.referenciaDevolucion ?? "", motivo: "", pin: "", con: servicio,
                    marca: marca, asentadas: &asentadas, sinRed: true
                )
                cambiarDevolucion(id: d.id, de: dueno) { $0.porAvisar = nil }
                trasDevolver(lista, r, paraElGerente: true, de: dueno)
            } catch {
                // Cambió la cuenta: lo que sigue lo manda quien corresponda.
                if error is CajaDeOtraSesion || !sesionVigente(marca) { return }
                let api: ApiError? = error as? ApiError
                if api?.codigo == 404 {
                    // El servidor no tiene la ruta: sigue en la lista y no se reintenta sola.
                    if sinRuta.insert(d.id).inserted { avisarDe(CobroConTerminal.noSePuedeDesdeAqui) }
                    continue
                }
                if CobroConTerminal.esPasajero(error) { return }
                // El dinero ya salió: nunca vuelve a pedirse. Lo que el API no anote se reintenta y va al corte.
                let dicho: String? = rechazoDelAviso(d.id, error, solo: true)
                if pinExigido.contains(d.id) {
                    // Otro cajero u otra caja: la venta queda abierta para el gerente.
                    avisarDe(CobroConTerminal.laRegistraElGerente)
                } else if let texto = dicho, texto == CobroConTerminal.yaAnotadaDistinta
                    || texto == CobroConTerminal.panelDevolviendo || texto == CobroConTerminal.noSePudoRegistrarEsta {
                    avisarDe(texto)
                }
            }
        }
    }

    /// El dinero ya salió y el servidor no aceptó registrarlo: nunca vuelve a pedirse. Devuelve qué decir, si algo.
    private func rechazoDelAviso(_ id: String, _ error: Error, solo: Bool = false) -> String? {
        let api: ApiError? = error as? ApiError
        let codigo: String = api.map { CobroConTerminal.codigoDe($0) } ?? ""
        if CobroConTerminal.codigoFinal(error) == CobroConTerminal.codigoDevuelta {
            cambiarDevolucion(id: id) { $0.porAvisar = nil }
            return nil
        }
        if codigo == CobroConTerminal.codigoTransicion {
            cambiarDevolucion(id: id) { $0.porAvisar = nil }
            registradaEnServidor(id, porQue: CobroConTerminal.devueltaPeroRegistrada)
            return CobroConTerminal.devueltaPeroRegistrada
        }
        if codigo == CobroConTerminal.codigoDistinta {
            paraElGerentePorRechazo(id, porQue: CobroConTerminal.yaAnotadaDistinta)
            return CobroConTerminal.yaAnotadaDistinta
        }
        if codigo == CobroConTerminal.codigoReembolso { return CobroConTerminal.panelDevolviendo }
        if codigo == CobroConTerminal.codigoSubiendo { return CobroConTerminal.seEstaSubiendo }
        // Pide PIN: deja de reintentarse solo y sale el botón en el Corte.
        if api?.codigo == 403 || codigo == CobroConTerminal.codigoPinGerente || codigo == CobroConTerminal.codigoPinRequerido
            || codigo == CobroConTerminal.codigoMotivoRequerido || codigo == CobroConTerminal.codigoTurnoCerrado {
            pinExigido.insert(id)
            return api?.mensaje ?? CobroConTerminal.servidorPidePin
        }
        if api?.codigo == 404 { return CobroConTerminal.noSePuedeAnotar }
        // No la acepta tal como se anotó: reintentar cada 30 s no lo arregla. Queda en el Corte para el gerente.
        if api?.codigo == 400 && solo {
            cambiarDevolucion(id: id) { $0.rechazada = true }
            return CobroConTerminal.noSePudoRegistrarEsta
        }
        if CobroConTerminal.esPasajero(error) { return CobroConTerminal.sinSenalParaRegistrar }
        return api?.mensaje ?? CobroConTerminal.noSePuedeAnotar
    }

    /// Ya se devolvió y falta registrarla: el gerente puede hacerlo desde el Corte.
    func faltaAvisarConPin(_ d: TaquillaDevolucion) -> Bool {
        return d.clientSaleId != nil && (d.porAvisar == true || (d.porRegistrar ?? 0) > 0.004)
    }

    /// «Registrar devolución»: el dinero ya se entregó; aquí solo se registra, con motivo y PIN de gerente. Devuelve por qué
    /// no se pudo; `nil` = registrada.
    func avisarConPin(id: String, motivo: String, pin: String) async -> String? {
        guard !enviandoDevolucion, let servicio = self.servicio,
              let d = devoluciones.first(where: { $0.id == id }), faltaAvisarConPin(d) else { return nil }
        let porque: String = motivo.trimmingCharacters(in: .whitespacesAndNewlines)
        let clave: String = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        if porque.isEmpty || clave.isEmpty { return CobroConTerminal.escribeMotivoYPin }
        // El API ya la tiene: se registra sin asentar dinero nuevo.
        if (d.porRegistrar ?? 0) > 0.004, let venta = d.clientSaleId {
            return await registrarEnCaja(clientSaleId: venta, motivo: porque, pin: clave)
        }
        guard let lista = prepararEnvio(id: id, delCajon: d.delCajon, montoTecleado: d.montoTecleado) else {
            return CobroConTerminal.noSeGuardoLaDevolucion
        }
        enviandoDevolucion = true
        defer { enviandoDevolucion = false }
        let marca: Int = generacion
        let dueno: Dueno? = duenoActual
        var asentadas = 0
        do {
            let r = try await enviarDevolucion(
                lista, referencia: lista.referenciaDevolucion ?? "", motivo: porque, pin: clave, con: servicio,
                marca: marca, asentadas: &asentadas
            )
            cambiarDevolucion(id: id, de: dueno) { $0.porAvisar = nil }
            trasDevolver(lista, r, paraElGerente: true, de: dueno)
            return nil
        } catch {
            if !sesionVigente(marca) { return nil }
            return rechazoDelAviso(id, error)
        }
    }

    /// Ya devuelto y sin registrar según el API, que no está entre los casos de este teléfono.
    var porRegistrarSoloEnServidor: [VentaDeCaja] {
        let delCorte: [TaquillaDevolucion] = TaquillaDevoluciones.delCorte(devoluciones, sessionId: turno?.sessionId)
        let locales = Set(delCorte.filter { $0.porRegistrar != nil || $0.porAvisar == true }.compactMap { $0.clientSaleId })
        return ventasDelServidor.filter { $0.porRegistrar > 0.004 && !locales.contains($0.clientSaleId) }
    }

    /// «Registrar devolución» de lo que el API ya tiene sin registrar: motivo y PIN de gerente. Devuelve por qué no se pudo;
    /// `nil` = registrada.
    func registrarEnCaja(clientSaleId: String, motivo: String, pin: String) async -> String? {
        let porque: String = motivo.trimmingCharacters(in: .whitespacesAndNewlines)
        let clave: String = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        if porque.isEmpty || clave.isEmpty { return CobroConTerminal.escribeMotivoYPin }
        guard !enviandoDevolucion, let servicio = self.servicio, let caja = terminal?.id else { return nil }
        enviandoDevolucion = true
        defer { enviandoDevolucion = false }
        do {
            let venta = try await servicio.registrarDevolucion(
                clientSaleId: clientSaleId, terminalId: caja, motivo: porque, pin: clave
            )
            registradaPorGerente(clientSaleId)
            ventasDelServidor = ventasDelServidor.map { (fila: VentaDeCaja) -> VentaDeCaja in
                if fila.clientSaleId != clientSaleId { return fila }
                if let v = venta { return v }
                var salida = fila
                salida.porRegistrar = 0
                return salida
            }
            return nil
        } catch {
            if CobroConTerminal.rutaInexistente(error) { return CobroConTerminal.noSePuedeAnotar }
            if CobroConTerminal.esPasajero(error) { return CobroConTerminal.sinSenalParaRegistrar }
            return (error as? ApiError)?.mensaje ?? CobroConTerminal.noSePuedeAnotar
        }
    }

    /// El API ya sabe qué pasó con una venta «por revisar»: se quita de la lista y se dice que no se devuelva.
    private func quitarRevisada(_ v: VentaDeCaja) {
        if !cola.porRevisar.contains(where: { $0.clientSaleId == v.clientSaleId }) { return }
        cola.quitar(clientSaleId: v.clientSaleId)
        guardarCola()
        if v.sinCobro {
            avisarDe(CobroConTerminal.sinCobroNoDevuelvas)
        } else if v.estado == .registrada {
            avisarDe(CobroConTerminal.revisadaRegistrada)
        } else {
            avisarDe(CobroConTerminal.revisadaDevuelta)
        }
    }

    /// Al abrir «Por revisar»: se pregunta por cada una, por si el gerente ya la resolvió.
    func revisarPorRevisar() async {
        guard let caja = terminal?.id, let servicio = self.servicio, !sinSenal else { return }
        for venta in porRevisar.prefix(10) {
            guard let v = try? await servicio.ventaDeCaja(clientSaleId: venta.clientSaleId, terminalId: caja) else { continue }
            if v.estado == .registrada || v.estado == .devuelta || v.sinCobro { quitarRevisada(v) }
        }
    }

    /// Las dos partes que faltan, como las dice el API: la app no las calcula.
    private func tomarRepartoDelServidor(_ v: VentaDeCaja) {
        guard v.repartoConocido == true, let falta = v.porDevolver, falta > 0.004,
              let enEfectivo = v.porDevolverEfectivo, let conTarjeta = v.porDevolverTarjeta,
              let caso = devoluciones.first(where: {
                  $0.clientSaleId == v.clientSaleId && $0.devuelto == nil && $0.enviada != true
              })
        else { return }
        cambiarDevolucion(id: caso.id) { $0 = $0.conReparto(falta, enEfectivo: enEfectivo, conTarjeta: conTarjeta) }
    }

    /// Al enseñar una devolución se lee la venta: lo ya devuelto (panel, gerente) no se vuelve a pedir.
    func revisarDevolucion(id: String) async {
        guard let venta = devoluciones.first(where: { $0.id == id && $0.devuelto == nil })?.clientSaleId,
              let caja = terminal?.id, let sesion = turno?.sessionId, let servicio = self.servicio, !sinSenal
        else { return }
        guard let v = try? await servicio.ventaDeCaja(clientSaleId: venta, terminalId: caja) else { return }
        // Mientras se manda una devolución desde aquí, lo leído puede ser de antes.
        if enviandoDevolucion || !devoluciones.contains(where: { $0.id == id && $0.devuelto == nil }) { return }
        aplicar(v, sesion: sesion)
        if v.estado == .devuelta { avisarDe(CobroConTerminal.yaEstabaDevuelta) }
    }

    /// El servidor dice que falta devolver de una venta que aquí ya se marcó devuelta: lo resuelve el gerente.
    var faltaSegunServidor: [VentaDeCaja] {
        let delCorte: [TaquillaDevolucion] = TaquillaDevoluciones.delCorte(devoluciones, sessionId: turno?.sessionId)
        return ventasDelServidor.filter { (v: VentaDeCaja) -> Bool in
            guard v.estado == .porDevolver || v.estado == .anulada, !v.sinCobro, (v.porDevolver ?? 0) > 0.004
            else { return false }
            let suyos: [TaquillaDevolucion] = delCorte.filter { $0.clientSaleId == v.clientSaleId }
            return !suyos.isEmpty && suyos.allSatisfy { $0.devuelto != nil && $0.porAvisar != true }
        }
    }

    /// Las ventas de caja del turno: el estado del servidor manda sobre lo que guarda el teléfono.
    @discardableResult
    func cargarVentasDelServidor() async -> Bool {
        guard let servicio = self.servicio, let sesion = turno?.sessionId else { return true }
        let marca: Int = generacion
        await avisarDevoluciones()
        let filas: [VentaDeCaja]
        do {
            filas = try await servicio.ventasDelTurno(sessionId: sesion)
        } catch {
            // Un servidor anterior no tiene la lista: no hay nada que revisar.
            return CobroConTerminal.rutaInexistente(error)
        }
        if !sesionVigente(marca) { return false }
        ventasDelServidor = filas
        for v in filas { aplicar(v, sesion: sesion) }
        return true
    }

    private func aplicar(_ v: VentaDeCaja, sesion: String) {
        let anotada: CobroEnTerminal? = cobrosAnotados.first { $0.clientSaleId == v.clientSaleId }
        if v.estado == .registrada || v.estado == .devuelta || v.sinCobro { quitarRevisada(v) }
        // Una venta puede tener más de un caso (lo que faltaba por devolver): lo que diga el servidor vale para todos.
        let casos: [TaquillaDevolucion] = devoluciones.filter { $0.clientSaleId == v.clientSaleId || $0.id == v.clientSaleId }
        let abiertos: [TaquillaDevolucion] = casos.filter { $0.devuelto == nil }
        switch v.estado {
        case .registrada:
            // La anotada se deja: su reenvío devuelve la misma orden y avisa que hay boletos por entregar.
            // Ya hay boletos: nadie devuelve. El caso no se borra, queda dicho en el Corte.
            for d in abiertos {
                registradaEnServidor(d.id, porQue: CobroConTerminal.registradaNoDevuelvas)
            }
        case .devuelta:
            if anotada != nil { quitarCobro(v.clientSaleId) }
            for d in abiertos { resolverDevolucion(id: d.id, referencia: v.devolucionReferencia) }
            // El API ya la tiene devuelta: no queda nada que avisarle ni que registrar.
            registradaPorGerente(v.clientSaleId)
        case .porDevolver, .anulada:
            // Las que siguen en «Por revisar» se resuelven allí: no se piden devolver dos veces.
            if cola.ventas.contains(where: { $0.clientSaleId == v.clientSaleId }) { return }
            if v.sinCobro {
                if anotada != nil { quitarCobro(v.clientSaleId) }
                for d in abiertos {
                    cambiarDevolucion(id: d.id) {
                        $0.paraGerente = true
                        $0.reportada = true
                        $0.motivo = CobroConTerminal.sinCobroNoDevuelvas
                    }
                }
                return
            }
            // Ya no queda nada por entregar (lo devuelto está registrado o por registrar): no se vuelve a pedir.
            if let queda = v.porDevolver, queda <= 0.004 {
                if anotada != nil { quitarCobro(v.clientSaleId) }
                for d in abiertos { resolverDevolucion(id: d.id, referencia: v.devolucionReferencia) }
                if v.porRegistrar <= 0.004 {
                    registradaPorGerente(v.clientSaleId)
                } else if let caso = casos.first(where: {
                    $0.porAvisar == true || $0.porRegistrar != nil || $0.devuelto == nil
                }) {
                    porRegistrarEnServidor(caso.id, v.porRegistrar)
                }
                return
            }
            // Entró dinero en una venta marcada «no devuelvas»: se vuelve a ofrecer.
            if (v.porDevolver ?? 0) > 0.004 {
                let cerradas: [TaquillaDevolucion] = abiertos.filter {
                    $0.motivo == CobroConTerminal.sinCobroNoDevuelvas || $0.motivo == CobroConTerminal.registradaNoDevuelvas
                        || $0.motivo == CobroConTerminal.devueltaPeroRegistrada
                }
                for d in cerradas {
                    cambiarDevolucion(id: d.id) {
                        $0.paraGerente = true
                        $0.reportada = false
                        $0.motivo = v.motivo
                    }
                }
            }
            // La que está a la vista se resuelve al reintentar.
            if casos.isEmpty && cobroEnTerminal?.clientSaleId == v.clientSaleId { return }
            if casos.isEmpty && !registrarDevolucion(casoDelServidor(v, sesion: sesion, cobro: anotada)) {
                avisarDe(CobroConTerminal.noSeGuardoLaDevolucion)
                return
            }
            if anotada != nil { quitarCobro(v.clientSaleId) }
            tomarCifraDelServidor(v)
            tomarRepartoDelServidor(v)
        case .sinRegistrar:
            break
        }
    }

    /// «Devuelve $porDevolver»: una devolución que todavía no se manda toma la cifra del servidor.
    private func tomarCifraDelServidor(_ v: VentaDeCaja) {
        guard let debido = v.porDevolver, debido > 0.004,
              let caso = devoluciones.first(where: {
                  $0.clientSaleId == v.clientSaleId && $0.devuelto == nil && $0.enviada != true
              })
        else { return }
        if caso.montoPorConfirmar != true && abs(caso.monto - debido) < 0.005 { return }
        cambiarDevolucion(id: caso.id) { $0 = $0.conCifra(debido) }
    }

    /// Lo que el servidor dice que hay que devolver, con lo que este teléfono sepa de la venta.
    func casoDelServidor(_ v: VentaDeCaja, sesion: String, cobro: CobroEnTerminal?) -> TaquillaDevolucion {
        let delServidor: TaquillaMetodoPago = v.forma == "CASH" ? .efectivo : (v.forma == "MIXED" ? .mixto : .tarjeta)
        let metodo: TaquillaMetodoPago = cobro?.metodo ?? delServidor
        let debido: Double? = v.porDevolver.flatMap { $0 > 0.004 ? $0 : nil }
        let sinCifra: Bool = debido == nil && cobro == nil && (v.porConfirmar || v.monto == nil)
        let monto: Double = debido ?? cobro?.total ?? (sinCifra ? 0 : (v.monto ?? 0))
        var caso = TaquillaDevolucion.sinBoleto(
            monto: monto, metodo: metodo, tarjeta: min(monto, cobro?.tarjeta ?? (metodo == .efectivo ? 0 : monto)),
            moneda: v.moneda, referencia: cobro?.referencia ?? v.referencia, clientSaleId: v.clientSaleId,
            terminalId: v.terminalId ?? terminal?.id ?? "", sessionId: v.sessionId ?? sesion, ahora: Formato.iso(Date()),
            // En efectivo no hay nada que anular en la terminal.
            origen: metodo == .efectivo ? .servidor : .cobradoSinBoleto
        )
        caso.motivo = v.motivo
        if cobro == nil && metodo == .mixto { caso.mixtoSinReparto = true }
        if sinCifra { caso.montoPorConfirmar = true }
        // La cifra de la venta: con ella cuadra el reparto que escriba el gerente.
        caso.montoDeLaVenta = v.monto
        if let c = cobro, !c.cajeroId.isEmpty { caso.cajeroId = c.cajeroId } else { caso.cajeroId = v.cajeroId }
        caso.paraGerente = true
        caso.funcion = cobro.flatMap { $0.resumen.funcion.isEmpty ? nil : $0.resumen.funcion }
        caso.lugares = cobro.flatMap { $0.resumen.lugares.isEmpty ? nil : $0.resumen.lugares }
        return caso
    }

    /// Un cambio confirmado: se lee lo que hay en el teléfono, se cambia y se escribe. `false` = no quedó guardado y lo de
    /// memoria no se toca.
    @discardableResult
    private func guardarDevoluciones(
        de dueno: Dueno? = nil, _ como: ([TaquillaDevolucion]) -> [TaquillaDevolucion]
    ) -> Bool {
        guard let d = dueno ?? duenoActual else { return false }
        let base: [TaquillaDevolucion] = almacen.devoluciones.lista(usuarioId: d.usuarioId, organizacionId: d.organizacionId)
        let siguiente: [TaquillaDevolucion] = como(base)
        if siguiente != base
            && !almacen.devoluciones.guardar(siguiente, usuarioId: d.usuarioId, organizacionId: d.organizacionId) { return false }
        // En pantalla solo la lista de quien está dentro.
        if esLaDeDentro(dueno) { devoluciones = siguiente }
        return true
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
        guard let v = cola.porRevisarConAccion.first(where: { (v: TaquillaVentaEnCola) in v.clientSaleId == clientSaleId })
        else { return }
        // El servidor no se entera de esto: queda anotada como devuelta para que nadie la devuelva otra vez.
        // Si ya se leyó que quedó registrada, devuelta o sin cobro, no hay nada que devolver.
        if let fila = ventasDelServidor.first(where: {
            $0.clientSaleId == v.clientSaleId && ($0.estado == .registrada || $0.estado == .devuelta || $0.sinCobro)
        }) {
            quitarRevisada(fila)
            return
        }
        let pedido: Double? = v.conflicto?.tipo == .porDevolver ? v.conflicto?.monto : nil
        let monto: Double = TaquillaDinero.redondear2(pedido ?? v.total)
        let ahora: String = Formato.iso(Date())
        if let abierta = devoluciones.first(where: { $0.clientSaleId == v.clientSaleId && $0.devuelto == nil }) {
            // Sin quedar escrita no sale de la lista.
            guard resolverDevolucion(id: abierta.id, porAvisar: true) else {
                avisarDe(CobroConTerminal.noSeGuardoLaDevolucion)
                return
            }
            cola.quitar(clientSaleId: clientSaleId)
            guardarCola()
            return
        }
        var caso = TaquillaDevolucion(
            id: v.clientSaleId, folio: nil, monto: monto, efectivo: monto, tarjeta: 0, moneda: "MXN", origen: .servidor,
            creada: ahora
        )
        caso.clientSaleId = v.clientSaleId
        caso.terminalId = v.terminalId
        caso.sessionId = v.sessionId
        caso.devuelto = ahora
        caso.porAvisar = true
        caso.cajeroId = usuarioId
        caso.motivo = CobroConTerminal.resueltaEnCaja
        caso.lugares = v.resumen
        caso.devueltaEnTurno = turno?.sessionId
        // Sin quedar escrita no sale de la lista.
        if !registrarDevolucion(caso) {
            avisarDe(CobroConTerminal.noSeGuardoLaDevolucion)
            return
        }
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
        if !sesionPropia { return }
        let marca: Int = generacion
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
            // Con la sesión de otro no se manda nada.
            if !sesionVigente(marca) { break }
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
        // Con letra grande el texto se desplazaba por debajo del reloj.
        .scrimBarraEstado()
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
