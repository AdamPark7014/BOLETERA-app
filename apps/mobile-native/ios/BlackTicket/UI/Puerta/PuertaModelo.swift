import Foundation
import Observation
import SwiftUI
import UIKit

/// Estado compartido de la PUERTA: la función elegida y el modo (Entrada/Salida) valen para las tres
/// pestañas (Escanear, En vivo y Buscar). Vive arriba de ellas, así cambiar de pestaña no pierde nada.
///
/// El API decide si un boleto pasa; este modelo solo manda la lectura, espera la respuesta y la enseña.
/// Un PASE nunca sale sin respuesta del servidor.
@MainActor
@Observable
final class PuertaModelo {

    // MARK: Función y modo

    private(set) var configurado = false
    var funciones: EstadoCarga<[PuertaFuncion]> = .inicial
    /// Aviso (no bloqueante) cuando falla recargar las funciones y ya había una lista.
    var avisoFunciones: String?
    private(set) var eventoId: String?
    private(set) var modo: ModoPuerta = .entrada
    var mostrandoFunciones = false

    // MARK: Escaneo

    /// Hay una lectura en el servidor. Mientras tanto el lector se pausa.
    var validando = false
    private(set) var veredicto: VeredictoPuerta?

    // MARK: En vivo

    var enVivo: EstadoCarga<PuertaEnVivo> = .inicial
    var avisoEnVivo: String?
    /// Aforo dentro: lo último del servidor, ajustado al instante con cada entrada o salida.
    var dentro: Int?

    // MARK: Buscar

    var consulta = ""
    var busqueda: EstadoCarga<[PuertaBoletoBuscado]>?
    var buscando = false
    var porAdmitir: PuertaBoletoBuscado?
    var admitiendo = false
    var errorAdmision: String?

    // MARK: Interno (no se observa)

    @ObservationIgnored private var puertaApi: PuertaApi?
    @ObservationIgnored private var local: PuertaLocal?
    @ObservationIgnored private var usuarioId = ""
    @ObservationIgnored private var antirrebote = AntirrebotePuerta()
    @ObservationIgnored private var contadorVeredictos = 0
    @ObservationIgnored private var contadorBusquedas = 0

    // MARK: Arranque

    /// Se llama una vez al abrir la interfaz: fija la sesión, recuerda la función y el modo, y carga las funciones.
    func iniciar(api: ApiClient, usuarioId: String) async {
        configurar(api: api, usuarioId: usuarioId)
        await cargarFunciones()
    }

    private func configurar(api: ApiClient, usuarioId: String) {
        guard !configurado else { return }
        self.puertaApi = PuertaApi(api: api)
        self.usuarioId = usuarioId
        let guardado = PuertaLocal(usuarioId: usuarioId)
        self.local = guardado
        self.eventoId = guardado.eventoElegido
        self.modo = guardado.modo
        self.configurado = true
    }

    // MARK: Funciones

    var funcionActual: PuertaFuncion? {
        guard let id = eventoId, let lista = funciones.valor else { return nil }
        return lista.first(where: { (f: PuertaFuncion) -> Bool in f.id == id })
    }

    func cargarFunciones() async {
        guard let puertaApi = puertaApi else { return }
        if funciones.valor == nil { funciones = .cargando }
        do {
            let lista = try await puertaApi.funciones()
            funciones = .listo(lista)
            avisoFunciones = nil
            // La función guardada pudo terminar o cambiar de organización: si ya no está, se vuelve a elegir.
            if let id = eventoId, !lista.contains(where: { (f: PuertaFuncion) -> Bool in f.id == id }) {
                elegirFuncion(nil)
            }
            // Con una sola función no hay nada que elegir.
            if eventoId == nil, lista.count == 1, let unica = lista.first {
                elegirFuncion(unica.id)
            }
        } catch {
            if esCancelacion(error) { return }
            if funciones.valor == nil {
                funciones = .desde(error)
            } else {
                avisoFunciones = mensajeDe(error)
            }
        }
    }

    func elegirFuncion(_ id: String?) {
        eventoId = id
        local?.guardarEvento(id)
        enVivo = .inicial
        avisoEnVivo = nil
        dentro = nil
        busqueda = nil
        buscando = false
        consulta = ""
        porAdmitir = nil
        errorAdmision = nil
        veredicto = nil
        contadorBusquedas += 1
        antirrebote.olvidar()
        mostrandoFunciones = false
    }

    func cambiarModo(_ nuevo: ModoPuerta) {
        guard nuevo != modo else { return }
        modo = nuevo
        local?.guardarModo(nuevo)
        antirrebote.olvidar()
        Haptica.toque(.light)
    }

    // MARK: Escanear

    /// Lectura de la cámara. Devuelve `true` si ya se atendió (se mandó o era el mismo código de hace
    /// un momento) y `false` si todavía no se pudo (hay otra lectura en el servidor): el lector la vuelve a intentar.
    @discardableResult
    func leido(_ texto: String) -> Bool {
        guard configurado, let evento = eventoId, let puertaApi = puertaApi else { return false }
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return true }
        if validando { return false }
        let reloj = ProcessInfo.processInfo.systemUptime
        if !antirrebote.permite(limpio, ahora: reloj) { return true }

        validando = true
        let modoActual = modo
        let usuario = usuarioId
        Task {
            let resultado = await puertaApi.escanear(qr: limpio, eventId: evento, modo: modoActual, usuarioId: usuario)
            self.terminarEscaneo(resultado, evento: evento)
        }
        return true
    }

    private func terminarEscaneo(_ resultado: ResultadoPuerta, evento: String) {
        validando = false
        // Si falló la señal el boleto no se marcó: se puede volver a leer de inmediato.
        if case .aviso = resultado { antirrebote.olvidar() }
        // Si cambió de función mientras se validaba, el veredicto se enseña igual (el servidor ya lo marcó),
        // pero el aforo de la función nueva no se toca.
        mostrar(resultado, ajustaAforo: evento == eventoId)
    }

    /// Enseña el veredicto, ajusta el aforo y vibra distinto según el resultado.
    private func mostrar(_ resultado: ResultadoPuerta, ajustaAforo: Bool = true) {
        if ajustaAforo, case .pase(let accion, _) = resultado { ajustarDentro(accion) }
        contadorVeredictos += 1
        veredicto = VeredictoPuerta(id: contadorVeredictos, resultado: resultado)
        vibrar(resultado)
        UIAccessibility.post(notification: .announcement, argument: resultado.textoParaVoz)
    }

    func descartar(_ id: Int) {
        if veredicto?.id == id { veredicto = nil }
    }

    private func ajustarDentro(_ accion: AccionPuerta) {
        guard let actual = dentro else { return }
        switch accion {
        case .salida: dentro = max(0, actual - 1)
        case .entrada, .reingreso: dentro = actual + 1
        }
    }

    /// Pase: un toque de éxito. Rechazo: tres golpes y error. Reingreso: aviso. Falla de red: dos golpes medios.
    private func vibrar(_ resultado: ResultadoPuerta) {
        switch resultado {
        case .pase(let accion, _):
            if accion == .reingreso {
                Haptica.aviso()
            } else {
                Haptica.exito()
            }
        case .rechazo:
            Haptica.golpes(3)
            Haptica.error()
        case .aviso:
            Haptica.golpes(2, estilo: .medium)
        }
    }

    // MARK: En vivo

    func refrescarEnVivo() async {
        guard let puertaApi = puertaApi, let evento = eventoId else { return }
        if enVivo.valor == nil { enVivo = .cargando }
        do {
            let datos = try await puertaApi.enVivo(eventId: evento)
            guard evento == eventoId else { return }
            enVivo = .listo(datos)
            avisoEnVivo = nil
            dentro = datos.dentro
        } catch {
            if esCancelacion(error) { return }
            guard evento == eventoId else { return }
            if enVivo.valor == nil {
                enVivo = .desde(error)
            } else {
                avisoEnVivo = mensajeDe(error)
            }
        }
    }

    // MARK: Buscar

    var consultaLimpia: String { consulta.trimmingCharacters(in: .whitespacesAndNewlines) }

    func buscar() async {
        guard let puertaApi = puertaApi, let evento = eventoId else { return }
        let q = consultaLimpia
        contadorBusquedas += 1
        let mio = contadorBusquedas
        guard q.count >= 2 else {
            busqueda = nil
            buscando = false
            return
        }
        buscando = true
        if busqueda?.valor == nil { busqueda = .cargando }
        do {
            let lista = try await puertaApi.buscar(eventId: evento, consulta: q)
            guard mio == contadorBusquedas else { return }
            busqueda = .listo(lista)
            buscando = false
        } catch {
            guard mio == contadorBusquedas else { return }
            buscando = false
            if esCancelacion(error) { return }
            busqueda = EstadoCarga<[PuertaBoletoBuscado]>.desde(error)
        }
    }

    func pedirAdmision(_ boleto: PuertaBoletoBuscado) {
        errorAdmision = nil
        porAdmitir = boleto
    }

    func cancelarAdmision() {
        if admitiendo { return }
        porAdmitir = nil
        errorAdmision = nil
    }

    /// «Dejar pasar» (o «Registrar salida») tras escribir el nombre del titular.
    func admitir(nombre: String) async {
        guard let puertaApi = puertaApi, let evento = eventoId, let boleto = porAdmitir else { return }
        let limpio = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty || admitiendo { return }
        admitiendo = true
        errorAdmision = nil
        let resultado = await puertaApi.admitirManual(
            eventId: evento, ticketId: boleto.id, nombre: limpio, modo: modo, usuarioId: usuarioId
        )
        admitiendo = false
        if evento != eventoId {
            // Cambió de función con la hoja abierta: el servidor ya respondió, el resultado se enseña igual.
            if case .aviso = resultado { return }
            mostrar(resultado, ajustaAforo: false)
            return
        }

        switch resultado {
        case .aviso(let aviso):
            // Sin señal o sin permiso: el boleto no se marcó; se queda la hoja para reintentar.
            errorAdmision = aviso.detalle
        case .rechazo(let rechazo) where rechazo.reintentable:
            errorAdmision = rechazo.detalle + " " + (rechazo.consejo ?? "")
        case .rechazo, .pase:
            porAdmitir = nil
            mostrar(resultado)
            if case .pase = resultado {
                // Ya entró: la búsqueda se refresca para que el estado del boleto quede al día.
                await buscar()
            }
        }
    }
}
