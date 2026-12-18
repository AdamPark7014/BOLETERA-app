import SwiftUI
import Observation

/// Entregar: buscar una orden por folio, nombre, correo o celular y marcarla como entregada.
/// `POST taquilla/willcall/lookup` (hasta 20 órdenes de la organización) y `POST taquilla/willcall/fulfill`.
/// No necesita turno abierto: solo el cajero y, si lo hay, la terminal.
@MainActor
@Observable
final class TaquillaEntregarModelo {

    var consulta = ""
    private(set) var estado: EstadoCarga<[TaquillaOrden]> = .inicial
    private(set) var terminoBuscado = ""
    private(set) var entregando: String?
    var paraEntregar: TaquillaOrden?
    var errorEntrega: String?
    /// «Solo la función de esta venta · Ver todas»: empieza filtrada y se quita con un toque.
    var soloFuncion = true
    /// Ids de las órdenes cuya entrega se confirmó en esta sesión de la app. La pantalla de «Cobrado» lo mira para dejar de
    /// ofrecer «Entregar boletos» y decir «Boletos entregados» (TQ3-05), aunque la orden no esté en una lista de búsqueda.
    private(set) var entregadas: Set<String> = []

    @ObservationIgnored private var caja: TaquillaCaja?
    @ObservationIgnored private var serie = 0

    /// El servidor pide al menos 2 letras o números.
    var puedeBuscar: Bool {
        return consulta.trimmingCharacters(in: .whitespacesAndNewlines).count >= 2
    }

    /// Hay una búsqueda en curso.
    var buscando: Bool {
        if case .cargando = estado { return true }
        return false
    }

    func configurar(caja: TaquillaCaja) {
        self.caja = caja
    }

    var usuarioId: String { return caja?.usuarioId ?? "" }

    // MARK: Buscar

    func buscar() async {
        let q = consulta.trimmingCharacters(in: .whitespacesAndNewlines)
        guard q.count >= 2 else { return }
        guard let servicio = caja?.servicio else { return }
        serie += 1
        let mia = serie
        terminoBuscado = q
        estado = .cargando
        do {
            let ordenes = try await servicio.buscarOrdenes(q)
            if mia != serie { return }
            estado = .listo(ordenes)
            caja?.notarSenal(sinSenal: false)
        } catch {
            if mia != serie { return }
            if esCancelacion(error) {
                estado = .inicial
                return
            }
            let sinSenal = TaquillaErrores.esSinSenal(error)
            caja?.notarSenal(sinSenal: sinSenal)
            estado = .fallo(
                mensaje: TaquillaErrores.aviso(error, porOmision: "No pudimos buscar. Inténtalo de nuevo."),
                sinSenal: sinSenal
            )
        }
    }

    /// Jalar para actualizar repite la última búsqueda sin borrar la lista de pantalla.
    func actualizar() async {
        // Con una búsqueda en curso no se actualiza: subir `serie` descartaría su respuesta y, si esta
        // actualización se cancelara, el estado se quedaría en «Buscando…» para siempre.
        if terminoBuscado.isEmpty || buscando { return }
        guard let servicio = caja?.servicio else { return }
        serie += 1
        let mia = serie
        do {
            let ordenes = try await servicio.buscarOrdenes(terminoBuscado)
            if mia != serie { return }
            estado = .listo(ordenes)
        } catch {
            if mia != serie || esCancelacion(error) { return }
            if estado.valor == nil {
                estado = .fallo(
                    mensaje: TaquillaErrores.aviso(error, porOmision: "No pudimos buscar. Inténtalo de nuevo."),
                    sinSenal: TaquillaErrores.esSinSenal(error)
                )
            }
        }
    }

    func limpiar() {
        serie += 1
        consulta = ""
        terminoBuscado = ""
        estado = .inicial
    }

    // MARK: Entregar

    func pedirEntrega(_ orden: TaquillaOrden) {
        if orden.entregada { return }
        errorEntrega = nil
        paraEntregar = orden
    }

    func cancelarEntrega() {
        if entregando != nil { return }
        paraEntregar = nil
        errorEntrega = nil
    }

    /// Marca la orden como entregada. Si no se sabe si el servidor la registró, se dice y se pide buscarla otra vez.
    func confirmarEntrega() async {
        guard entregando == nil, let orden = paraEntregar else { return }
        guard let caja = self.caja, let servicio = caja.servicio, let uid = caja.usuarioId else {
            errorEntrega = "Todavía no está lista la sesión. Inténtalo de nuevo."
            return
        }
        entregando = orden.id
        errorEntrega = nil
        defer { entregando = nil }
        do {
            let r = try await servicio.entregar(orderId: orden.id, cajeroId: uid, terminalId: caja.terminal?.id)
            let cuando: String = r.entregadaEn ?? Formato.iso(Date())
            let quien: String = r.entregadaPor ?? uid
            marcarEntregada(orden.id, en: cuando, por: quien)
            entregadas.insert(orden.id)
            paraEntregar = nil
            caja.notarSenal(sinSenal: false)
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            let sinSenal = TaquillaErrores.esSinSenal(error)
            caja.notarSenal(sinSenal: sinSenal)
            if TaquillaErrores.esIncierto(error) {
                let causa = sinSenal ? "Sin señal. " : "El servidor no contestó bien. "
                errorEntrega = causa + "No sabemos si se registró la entrega: busca la orden otra vez para revisar antes de volver a intentar."
            } else {
                errorEntrega = TaquillaErrores.aviso(error, porOmision: "No se pudo registrar la entrega. Inténtalo de nuevo.")
            }
            Retroalimentacion.fallo()
        }
    }

    private func marcarEntregada(_ ordenId: String, en cuando: String, por quien: String) {
        guard case .listo(let ordenes) = estado else { return }
        var nuevas: [TaquillaOrden] = []
        for orden in ordenes {
            if orden.id == ordenId {
                nuevas.append(orden.conEntrega(en: cuando, por: quien))
            } else {
                nuevas.append(orden)
            }
        }
        estado = .listo(nuevas)
    }
}
