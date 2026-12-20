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
    private(set) var errorCierre: String?
    private(set) var pinFallo: TaquillaFalloPin = .ninguno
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

    @ObservationIgnored private var caja: TaquillaCaja?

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
    func empezarCierre(con resumen: TaquillaResumen) {
        errorCierre = nil
        pinFallo = .ninguno
        baseCierre = TaquillaBaseCierre(resumen: resumen)
    }

    /// Manda el efectivo contado. `pin` solo se usa si el servidor lo exige; nunca se guarda.
    func cerrar(contadoTexto: String, pin: String) async {
        if cerrando { return }
        guard let caja = self.caja, let servicio = caja.servicio, let turno = caja.turno else {
            errorCierre = "No hay un turno abierto para cerrar."
            return
        }
        guard let contado = TaquillaDinero.montoDeTexto(contadoTexto) else {
            errorCierre = "Escribe cuánto efectivo contaste."
            return
        }
        // T5: con ventas sin enviar el corte del servidor no cuadra con el cajón; no se cierra hasta que lleguen.
        if let aviso = TaquillaCorteV2.avisoNoCerrar(pendientes: caja.pendientesSinSenal) {
            errorCierre = aviso
            Retroalimentacion.fallo()
            return
        }
        cerrando = true
        errorCierre = nil
        pinFallo = .ninguno
        defer { cerrando = false }
        let pinLimpio = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            let reporte = try await servicio.cerrarTurno(
                sessionId: turno.sessionId,
                contado: contado,
                pin: pinLimpio.isEmpty ? nil : pinLimpio
            )
            cierre = reporte
            ultimoCierre = reporte
            caja.olvidarTurno()
            estado = .inicial
            avisoRefresco = nil
            caja.notarSenal(sinSenal: false)
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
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
    }
}
