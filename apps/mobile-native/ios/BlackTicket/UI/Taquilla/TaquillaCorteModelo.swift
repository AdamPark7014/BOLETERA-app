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
    private(set) var cerrando = false
    private(set) var errorCierre: String?
    private(set) var pinFallo: TaquillaFalloPin = .ninguno
    /// Reporte del cierre que se está mostrando en la hoja.
    private(set) var cierre: TaquillaCierre?
    /// Último cierre de esta sesión de la app (se enseña con la caja cerrada).
    private(set) var ultimoCierre: TaquillaCierre?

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
            estado = .listo(resumen)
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

    // MARK: Cerrar caja

    /// Prepara la hoja de cierre: sin errores viejos.
    func empezarCierre() {
        errorCierre = nil
        pinFallo = .ninguno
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
                Haptica.error()
                return
            }
            if TaquillaErrores.turnoNoExiste(error) {
                caja.olvidarTurno()
                errorCierre = "El turno ya no existe en el servidor. No hay nada que cerrar."
                Haptica.error()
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
            Haptica.error()
        }
    }

    /// Se cerró la hoja después del reporte.
    func descartarCierre() {
        cierre = nil
        errorCierre = nil
        pinFallo = .ninguno
    }
}
