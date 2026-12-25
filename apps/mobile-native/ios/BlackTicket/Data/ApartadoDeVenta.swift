import Foundation

/// Qué hacer al tocar «Cobrar» según lo que hay apartado.
enum AlCobrar: Equatable {
    case cobrar, reapartar, bloquear
}

/// Lo que contesta el servidor al preguntar por el apartado propio o al pedir renovarlo.
enum EnServidor: Equatable {
    case vivo(TaquillaApartado)
    /// Ya no es un apartado de esta caja (venció, se soltó o ya se vendió): se puede pedir otro.
    case muerto
    /// No se alarga o no se sabe: NO se suelta; corre el reloj que había.
    case conservar(volverAProbar: Bool)
}

/// Lo que quedó de lo pendiente al reabrir: con cuál se sigue, cuáles se sueltan y de cuáles no hubo respuesta.
struct ApartadoRetomado: Equatable {
    var sigue: TaquillaApartado?
    var porSoltar: [TaquillaApartado] = []
    var enDuda: [TaquillaApartado] = []
}

/// Apartar y soltar van en fila: nada se pide mientras lo anterior sigue en el aire (cerrar y reabrir el cobro muy rápido).
@MainActor
final class FilaDeApartado {
    private var ultima: Task<Void, Never>?

    nonisolated init() {}

    @discardableResult
    func agregar(_ paso: @escaping @MainActor () async -> Void) -> Task<Void, Never> {
        let anterior: Task<Void, Never>? = ultima
        let nueva = Task { @MainActor in
            await anterior?.value
            await paso()
        }
        ultima = nueva
        return nueva
    }
}

/// Lo apartado y lo que se cobra tienen que ser LA MISMA venta (función, zona, cantidad y asientos). El API contesta 400
/// `HOLDS_MISMATCH` si no cuadran, así que la app nunca manda `holdIds` de otra venta: se sueltan y se apartan los suyos, y si no se
/// puede, no se cobra. Mismo contrato que Android (`ApartadoDeVenta`).
enum ApartadoDeVenta {
    static let cambio = "La venta cambió: se están apartando sus lugares. Revisa y toca «Cobrar» otra vez."
    static let sinApartarTrasCambio =
        "La venta cambió y no se pudieron apartar sus lugares. No se puede cobrar: cierra el cobro y vuelve a abrirlo."
    static let sinConfirmar =
        "No pudimos confirmar con el servidor los lugares que quedaron apartados en esta caja. Revisa la señal, cierra el cobro y "
        + "vuelve a abrirlo."

    /// ¿Hay que pedir lugares? No, si los que se tienen siguen vigentes y son de esta venta (renovar no pide otros).
    static func hayQuePedir(vigente: Bool, mismaVenta: Bool) -> Bool {
        return !(vigente && mismaVenta)
    }

    private static let muertos: Set<String> = ["HOLD_EXPIRED", "HOLD_NOT_YOURS", "HOLD_CONVERTED"]

    static func preguntar(_ pedir: () async throws -> TaquillaApartado) async -> EnServidor {
        do {
            return .vivo(try await pedir())
        } catch {
            guard let api = error as? ApiError else { return .conservar(volverAProbar: true) }
            if let codigo = api.codigoError, muertos.contains(codigo) { return .muerto }
            // 404: API anterior sin la ruta. Tope o pagando: insistir no cambia nada.
            let quieto: Bool = api.codigo == 404 || api.codigoError == "HOLD_RENEW_LIMIT" || api.codigoError == "SEAT_PAYING"
            return .conservar(volverAProbar: !quieto)
        }
    }

    /// Al reabrir: lo que quedó sin soltar de ESTA venta se consulta antes de tocarlo y, si vive (o el API todavía no sabe
    /// contestar), se sigue con él en vez de soltarlo y pedir otro. Lo de otra venta, lo vencido y lo que el servidor ya
    /// rechazó (sin `venta`) se sueltan como siempre.
    static func retomar(
        _ pendientes: [TaquillaApartado], venta: String, ahora: Date = Date(),
        consultar: ([String]) async throws -> TaquillaApartado
    ) async -> ApartadoRetomado {
        var resultado = ApartadoRetomado()
        for lote in pendientes {
            if resultado.sigue != nil || lote.venta != venta || !lote.vigente(ahora: ahora) {
                resultado.porSoltar.append(lote)
                continue
            }
            let respuesta: EnServidor = await preguntar { try await consultar(lote.holdIds) }
            switch respuesta {
            case .vivo(var nuevo):
                nuevo.venta = venta
                resultado.sigue = nuevo
            case .muerto:
                break
            case .conservar(let volverAProbar):
                if volverAProbar {
                    resultado.enDuda.append(lote)
                } else {
                    resultado.sigue = lote
                }
            }
        }
        return resultado
    }

    /// Lo que se intentó soltar y el servidor no confirmó. Antes de pedir lugares otra vez se vuelve a soltar (el API acepta soltar
    /// dos veces); solo se reutiliza lo que `retomar` confirmó antes con el servidor. Devuelve lo que sigue sin confirmar; lo
    /// vencido ya se soltó solo.
    static func soltarPendientes(
        _ pendientes: [TaquillaApartado], ahora: Date = Date(), soltar: ([String]) async throws -> Void
    ) async -> [TaquillaApartado] {
        var quedan: [TaquillaApartado] = []
        for apartado in pendientes where apartado.vigente(ahora: ahora) {
            if await TaquillaApartados.devolver(apartado.holdIds, liberar: soltar) != nil { quedan.append(apartado) }
        }
        return quedan
    }

    static func clave(sessionId: String, venta: TaquillaVenta) -> String {
        let partes: [String] = [
            sessionId, venta.eventId, venta.offerId, String(venta.cantidad), venta.asientos.sorted().joined(separator: ","),
        ]
        return partes.joined(separator: "|")
    }

    /// Los ids que se pueden mandar con esta venta: solo si se apartaron para ella.
    static func holdIds(_ apartado: TaquillaApartado?, claveApartada: String?, claveVenta: String?) -> [String]? {
        guard let apartado, let claveVenta, claveApartada == claveVenta else { return nil }
        return apartado.holdIds
    }

    /// ¿Lo elegido está garantizado por lo que esta caja ya apartó? Entonces «libres» (que ya descuenta esos lugares) no puede quitar
    /// la zona ni bajar la cantidad a media venta.
    static func eleccionAsegurada(cobroAbierto: Bool, hayApartado: Bool, claveApartada: String?, claveVenta: String?) -> Bool {
        return cobroAbierto && hayApartado && claveVenta != nil && claveApartada == claveVenta
    }

    /// `cambioPendiente`: la venta cambió con lugares apartados y todavía no se apartan los suyos.
    static func alCobrar(hayApartado: Bool, claveApartada: String?, claveVenta: String?, cambioPendiente: Bool) -> AlCobrar {
        if hayApartado { return claveApartada == claveVenta ? .cobrar : .reapartar }
        return cambioPendiente ? .bloquear : .cobrar
    }

    /// El servidor dijo que los apartados mandados no son los lugares de la venta.
    static func noSonLosLugares(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        return api.codigo == 400 && api.codigoError == "HOLDS_MISMATCH"
    }
}
