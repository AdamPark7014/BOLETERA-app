import SwiftUI
import Observation

/// Corte: resumen vivo del turno y cierre de caja.
/// `GET taquilla/session/summary` y `POST taquilla/session/end`. El PIN de gerente solo se pide cuando la
/// diferencia pasa del umbral que manda el servidor; viaja en la petición y no se guarda.
@MainActor
@Observable
final class TaquillaCorteModelo {

    private(set) var estado: EstadoCarga<TaquillaResumen> = .inicial
    /// Aviso cuando falló un refresco pero ya había datos en pantalla.
    private(set) var avisoRefresco: String?
    /// El servidor contestó 403: esta cuenta no puede ver el corte (no es falta de señal: «Reintentar» no sirve).
    private(set) var sinPermiso = false
    private(set) var cerrando = false
    /// Preguntando al servidor antes de cerrar: un segundo toque no abre otro cierre.
    @ObservationIgnored private var revisandoVentas = false
    private(set) var errorCierre: String?
    private(set) var pinFallo: TaquillaFalloPin = .ninguno
    /// No se pudieron leer las ventas del turno en el servidor: cerrar pide el PIN de gerente.
    private(set) var sinRevisar = false
    /// El API pidió PIN porque hay devoluciones sin registrar: el campo sale con su explicación.
    private(set) var pinPorRegistrar = false
    /// Reporte del cierre que se está mostrando en la hoja.
    private(set) var cierre: TaquillaCierre?
    /// Último cierre de esta sesión de la app (se enseña con la caja cerrada).
    private(set) var ultimoCierre: TaquillaCierre?
    /// Retiro de efectivo a media jornada (siempre con el PIN del gerente).
    private(set) var retirando = false
    private(set) var errorRetiro: String?
    /// TQ3-03: lo que la hoja de «Cerrar caja» enseña como «Debe haber» y usa para pedir el PIN. Sale del MISMO resumen
    /// que dibuja Corte y se fija al abrir la hoja (con la hoja abierta sigue al último resumen que llega). `nil` = no hay
    /// hoja de cierre abierta.
    private(set) var baseCierre: TaquillaBaseCierre?
    /// La hoja de cierre es la de «Cerrar con supervisor»: hay ventas todavía en proceso en el servidor y un gerente autoriza el
    /// cierre con su PIN. Esas ventas quedan «Por revisar».
    private(set) var cierreConSupervisor = false

    @ObservationIgnored private var caja: TaquillaCaja?

    /// Las ventas que seguían en proceso y quedan «Por revisar» al cerrar (se enseñan en el reporte del cierre, con monto y folio).
    /// Una foto del momento del cierre: no cambia aunque la cola se mueva con el reporte abierto.
    private(set) var enProcesoAlCerrar: [TaquillaVentaEnCola] = []

    /// Cobros de la terminal sin registrar o sin anotar su devolución: el corte los recibe, pero cerrar pide el PIN del gerente.
    var sinRegistrarAlCerrar: Int { return caja?.sinRegistrarAlCerrar ?? 0 }

    func configurar(caja: TaquillaCaja) {
        self.caja = caja
    }

    // MARK: Cargar

    func cargar() async {
        guard let caja = self.caja, let servicio = caja.servicio, let turno = caja.turno else { return }
        if estado.valor == nil { estado = .cargando }
        do {
            let resumen = try await servicio.resumen(sessionId: turno.sessionId)
            registrar(resumen: resumen)
            avisoRefresco = nil
            caja.notarSenal(sinSenal: false)
            await caja.cargarVentasDelServidor()
        } catch {
            if esCancelacion(error) { return }
            if TaquillaErrores.turnoNoExiste(error) {
                // El servidor ya no conoce el turno: se olvida el guardado y se ofrece abrir la caja.
                caja.olvidarTurno()
                estado = .inicial
                avisoRefresco = nil
                return
            }
            if TaquillaCorteV2.esSinPermiso(error) {
                // 403: no hay datos que enseñar ni nada que reintentar; se dice con palabras de la operación.
                sinPermiso = true
                estado = .fallo(mensaje: TaquillaCorteV2.detalleSinPermiso, sinSenal: false)
                avisoRefresco = nil
                return
            }
            let mensaje = TaquillaErrores.aviso(error, porOmision: "No pudimos cargar el corte.")
            let sinSenal = TaquillaErrores.esSinSenal(error)
            caja.notarSenal(sinSenal: sinSenal)
            if estado.valor != nil {
                avisoRefresco = mensaje
            } else {
                estado = .fallo(mensaje: mensaje, sinSenal: sinSenal)
            }
        }
    }

    /// Guarda el resumen que llegó del servidor. Es la ÚNICA puerta por la que cambia lo que Corte enseña y lo que la hoja
    /// de cierre usa: si hay una hoja de cierre abierta (sin reporte todavía), su base sigue a este resumen.
    func registrar(resumen: TaquillaResumen) {
        estado = .listo(resumen)
        sinPermiso = false
        if baseCierre != nil && cierre == nil {
            baseCierre = TaquillaBaseCierre(resumen: resumen)
        }
    }

    // MARK: Cerrar caja

    /// Prepara la hoja de cierre con el resumen que Corte tiene a la vista: sin errores viejos. La hoja se presenta con
    /// esta base (`sheet(item:)`), nunca antes: «Debe haber» no puede salir en $0.00 por un valor sin cargar (TQ3-03).
    func empezarCierre(con resumen: TaquillaResumen, conSupervisor: Bool = false) {
        errorCierre = nil
        pinFallo = .ninguno
        sinRevisar = false
        pinPorRegistrar = false
        cierreConSupervisor = conSupervisor
        baseCierre = TaquillaBaseCierre(resumen: resumen)
        // Lo que el servidor tenga sin registrar entra al cierre.
        let caja: TaquillaCaja? = self.caja
        Task { await caja?.cargarVentasDelServidor() }
    }

    /// Manda el efectivo contado. `pin` solo se usa si el servidor lo exige; nunca se guarda.
    func cerrar(contadoTexto: String, pin: String) async {
        if cerrando || revisandoVentas { return }
        guard let caja = self.caja, let servicio = caja.servicio, let turno = caja.turno else {
            errorCierre = "No hay un turno abierto para cerrar."
            return
        }
        guard let contado = TaquillaDinero.montoDeTexto(contadoTexto) else {
            errorCierre = "Escribe cuánto efectivo contaste."
            return
        }
        let pinLimpio = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        // T5: con ventas sin enviar el corte del servidor no cuadra con el cajón; no se cierra hasta que lleguen. Única salida: las
        // que siguen «en proceso» más de 15 minutos y con 3 reintentos, con el PIN de un gerente (se comprueba abajo).
        var conSupervisor = false
        if let aviso = TaquillaCorteV2.avisoNoCerrar(pendientes: caja.pendientesSinSenal) {
            guard cierreConSupervisor, caja.cierreConSupervisorPosible else {
                errorCierre = aviso
                Retroalimentacion.fallo()
                return
            }
            if pinLimpio.isEmpty {
                errorCierre = "Un supervisor tiene que escribir su PIN de gerente para cerrar con ventas en proceso."
                Retroalimentacion.fallo()
                return
            }
            conSupervisor = true
        }
        // Con un envío de la cola en vuelo la cola puede cambiar a medias (una devolución, un rechazo): se espera a que termine.
        if conSupervisor && caja.sincronizando {
            errorCierre = "Se está enviando una venta. Espera un momento e inténtalo otra vez."
            Retroalimentacion.fallo()
            return
        }
        // Cobros de terminal sin registrar: el turno solo se cierra con el PIN de gerente y quedan anotados en el corte.
        revisandoVentas = true
        let revisado: Bool = await caja.cargarVentasDelServidor()
        revisandoVentas = false
        sinRevisar = !revisado
        if !revisado && pinLimpio.isEmpty {
            errorCierre = CobroConTerminal.sinRevisarEnServidor
            Retroalimentacion.fallo()
            return
        }
        let sinRegistrar: [CobroEnTerminal] = caja.cobrosPorReportar
        let casos: [TaquillaDevolucion] = caja.casosDeEsteCorte
        let soloEnServidor: [VentaDeCaja] = caja.sinRegistrarSoloEnServidor
        if (!sinRegistrar.isEmpty || !casos.isEmpty || !soloEnServidor.isEmpty) && pinLimpio.isEmpty {
            errorCierre = CobroConTerminal.faltaElPinParaCerrar
            Retroalimentacion.fallo()
            return
        }
        let pendientes: [[String: Any]] = CobroConTerminal.ventasParaElCorte(
            cobros: sinRegistrar, casos: casos, cajeroId: caja.usuarioId ?? "", delServidor: soloEnServidor
        )
        cerrando = true
        caja.cierreEnCurso = true
        errorCierre = nil
        pinFallo = .ninguno
        defer {
            cerrando = false
            caja.cierreEnCurso = false
        }
        if conSupervisor {
            let autorizado: Bool = await autorizarCierreConSupervisor(caja: caja, servicio: servicio, pin: pinLimpio)
            if !autorizado { return }
            // Con el PIN ya comprobado se vuelve a mirar la cola: si algo cambió, la condición del supervisor ya no vale.
            guard caja.cierreConSupervisorPosible else {
                errorCierre = TaquillaCorteV2.avisoNoCerrar(pendientes: caja.pendientesSinSenal)
                    ?? "La cola de ventas cambió. Revisa el corte e inténtalo de nuevo."
                Retroalimentacion.fallo()
                return
            }
        }
        do {
            let reporte = try await servicio.cerrarTurno(
                sessionId: turno.sessionId,
                contado: contado,
                pin: pinLimpio.isEmpty ? nil : pinLimpio,
                pendientes: pendientes,
                motivo: pendientes.isEmpty ? nil : CobroConTerminal.motivoDelCierre,
                sinLeer: !revisado
            )
            caja.anotarEnElCorte(cobrados: sinRegistrar, casos: casos)
            cierre = reporte
            ultimoCierre = reporte
            enProcesoAlCerrar = caja.enProceso
            caja.olvidarTurno()
            estado = .inicial
            avisoRefresco = nil
            caja.notarSenal(sinSenal: false)
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            // El cierre recontó y algo cambió: se vuelve a enseñar el corte antes de cerrar.
            if let api = error as? ApiError, CobroConTerminal.codigoDe(api) == CobroConTerminal.codigoCorteCambio {
                errorCierre = CobroConTerminal.corteCambio
                Retroalimentacion.fallo()
                if let resumen = try? await servicio.resumen(sessionId: turno.sessionId) { registrar(resumen: resumen) }
                await caja.cargarVentasDelServidor()
                return
            }
            if let api = error as? ApiError, CobroConTerminal.codigoDe(api) == CobroConTerminal.codigoPinGerente {
                pinPorRegistrar = true
                errorCierre = CobroConTerminal.cierreConPorRegistrar
                Retroalimentacion.fallo()
                return
            }
            if TaquillaErrores.turnoYaCerrado(error) {
                // La caja sigue. Lo guardado no se da por reportado.
                caja.olvidarTurno()
                estado = .inicial
                errorCierre = CobroConTerminal.turnoYaCerrado
                caja.avisarDe(CobroConTerminal.turnoYaCerrado)
                Retroalimentacion.fallo()
                return
            }
            let falloPin = TaquillaErrores.falloDePin(error)
            if falloPin != .ninguno {
                pinFallo = falloPin
                if falloPin == .invalido {
                    errorCierre = "PIN de gerente incorrecto. Pídelo al gerente e inténtalo otra vez."
                } else {
                    errorCierre = TaquillaErrores.aviso(error, porOmision: "La organización no tiene PIN de gerente configurado.")
                }
                Retroalimentacion.fallo()
                return
            }
            if TaquillaErrores.turnoNoExiste(error) {
                caja.olvidarTurno()
                errorCierre = "El turno ya no existe en el servidor. No hay nada que cerrar."
                Retroalimentacion.fallo()
                return
            }
            let sinSenal = TaquillaErrores.esSinSenal(error)
            caja.notarSenal(sinSenal: sinSenal)
            if TaquillaErrores.esIncierto(error) {
                let causa = sinSenal ? "Sin señal. " : "El servidor no contestó bien. "
                errorCierre = causa + "No sabemos si se cerró la caja: vuelve a tocar «Cerrar caja». Cerrar dos veces no duplica nada."
            } else {
                errorCierre = TaquillaErrores.aviso(error, porOmision: "No se pudo cerrar la caja. Inténtalo de nuevo.")
            }
            Retroalimentacion.fallo()
        }
    }

    /// Con ventas todavía en proceso el cierre lo autoriza un gerente con su PIN (`POST taquilla/manager-pin/verify`, el mismo
    /// permiso de las cortesías y de los cierres con diferencia: no hay uno nuevo). Devuelve `true` si el PIN sirvió.
    private func autorizarCierreConSupervisor(caja: TaquillaCaja, servicio: TaquillaServicio, pin: String) async -> Bool {
        guard let org = caja.organizacionId else {
            errorCierre = "Todavía no está lista la caja. Inténtalo de nuevo."
            return false
        }
        do {
            try await servicio.verificarPin(organizacionId: org, pin: pin)
            return true
        } catch {
            if esCancelacion(error) { return false }
            let falloPin = TaquillaErrores.falloDePin(error)
            if falloPin != .ninguno {
                pinFallo = falloPin
                if falloPin == .invalido {
                    errorCierre = "PIN de gerente incorrecto. Pídeselo al supervisor e inténtalo otra vez."
                } else {
                    errorCierre = TaquillaErrores.aviso(error, porOmision: "La organización no tiene PIN de gerente configurado.")
                }
            } else {
                caja.notarSenal(sinSenal: TaquillaErrores.esSinSenal(error))
                errorCierre = TaquillaErrores.aviso(error, porOmision: "No pudimos comprobar el PIN. Inténtalo de nuevo.")
            }
            Retroalimentacion.fallo()
            return false
        }
    }

    // MARK: Retirar efectivo

    func empezarRetiro() {
        errorRetiro = nil
    }

    /// Saca efectivo de la caja a media jornada: `POST taquilla/session/cash-drop`. El corte se actualiza con la
    /// respuesta. El PIN viaja en la petición y no se guarda. Devuelve `true` si quedó registrado.
    func retirar(montoTexto: String, nota: String, pin: String) async -> Bool {
        if retirando { return false }
        let monto: Double? = TaquillaDinero.montoDeTexto(montoTexto)
        if let falta = TaquillaAutorizar.faltaParaRetiro(monto: monto, pin: pin) {
            errorRetiro = falta
            Retroalimentacion.fallo()
            return false
        }
        guard let caja = self.caja, let servicio = caja.servicio, let turno = caja.turno, let monto else {
            errorRetiro = "No hay un turno abierto."
            return false
        }
        retirando = true
        errorRetiro = nil
        defer { retirando = false }
        let pinLimpio = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            let resumen = try await servicio.retirar(
                sessionId: turno.sessionId,
                cajeroId: caja.usuarioId,
                monto: monto,
                nota: String(nota.prefix(80)),
                pin: pinLimpio
            )
            registrar(resumen: resumen)
            avisoRefresco = nil
            caja.notarSenal(sinSenal: false)
            Haptica.exito()
            return true
        } catch {
            if esCancelacion(error) { return false }
            let falloPin = TaquillaErrores.falloDePin(error)
            if let mensaje = TaquillaAutorizar.mensajeDeFallo(falloPin) {
                errorRetiro = mensaje
            } else if TaquillaErrores.turnoNoExiste(error) {
                caja.olvidarTurno()
                errorRetiro = "El turno ya no existe en el servidor."
            } else {
                caja.notarSenal(sinSenal: TaquillaErrores.esSinSenal(error))
                errorRetiro = TaquillaErrores.aviso(error, porOmision: "No se pudo registrar el retiro.")
            }
            Retroalimentacion.fallo()
            return false
        }
    }

    /// Se cerró la hoja después del reporte.
    func descartarCierre() {
        cierre = nil
        errorCierre = nil
        pinFallo = .ninguno
        baseCierre = nil
        pinPorRegistrar = false
        cierreConSupervisor = false
        enProcesoAlCerrar = []
    }
}
