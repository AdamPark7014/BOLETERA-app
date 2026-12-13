import Foundation

/// Copia de los boletos en el teléfono, para que el QR funcione sin señal.
///
/// Lo que se guarda es la respuesta cruda del API (trae la clave de firma de cada boleto, que ES la
/// credencial de entrada), así que va al Llavero (Keychain) y nunca a UserDefaults ni a un archivo.
/// Al leer se vuelve a interpretar con `WalletParser`: lo guardado siempre gana sobre la red cuando
/// no hay señal.
struct AlmacenCartera {
    let almacen: AlmacenSeguro

    private let claveIndice = "ordenes"
    private let claveMias = "mine_cache"

    private func claveOrden(_ publicId: String) -> String { "cartera:\(publicId)" }

    /// Folios de orden con copia guardada.
    func ordenesGuardadas() -> [String] {
        guard let datos = almacen.leer(claveIndice),
              let lista = try? JSONDecoder().decode([String].self, from: datos) else { return [] }
        return lista
    }

    private func guardarIndice(_ lista: [String]) {
        if let datos = try? JSONEncoder().encode(lista.sorted()) {
            almacen.guardar(datos, clave: claveIndice)
        }
    }

    func leerOrden(_ publicId: String) -> Data? { almacen.leer(claveOrden(publicId)) }

    func guardarOrden(_ publicId: String, datos: Data) {
        almacen.guardar(datos, clave: claveOrden(publicId))
        var indice = Set(ordenesGuardadas())
        indice.insert(publicId)
        guardarIndice(Array(indice))
    }

    func olvidarOrden(_ publicId: String) {
        almacen.borrar(claveOrden(publicId))
        var indice = Set(ordenesGuardadas())
        indice.remove(publicId)
        guardarIndice(Array(indice))
    }

    /// Respuesta de `GET orders/mine/wallet`.
    func leerMias() -> Data? { almacen.leer(claveMias) }

    func guardarMias(_ datos: Data) { almacen.guardar(datos, clave: claveMias) }

    /// Cierre de sesión o cambio de cuenta: no deben quedar boletos ni claves de la cuenta anterior.
    func borrarTodo() {
        for folio in ordenesGuardadas() { almacen.borrar(claveOrden(folio)) }
        almacen.borrar(claveIndice)
        almacen.borrar(claveMias)
    }
}

/// Sesión de invitado para apartar y pase de la fila virtual por evento.
struct AlmacenCompra {
    let almacen: AlmacenSeguro

    private let claveInvitado = "guestSessionId"
    private let claveInvitadoVence = "guestExpiresAt"
    private let claveIndicePases = "queuePasses"

    private func clavePase(_ eventId: String) -> String { "queuePass:\(eventId)" }

    func sesionInvitado() -> (id: String, venceEn: String?)? {
        guard let id = almacen.leerTexto(claveInvitado), !id.isEmpty else { return nil }
        return (id, almacen.leerTexto(claveInvitadoVence))
    }

    func guardarSesionInvitado(id: String, venceEn: String?) {
        almacen.guardarTexto(id, clave: claveInvitado)
        if let venceEn {
            almacen.guardarTexto(venceEn, clave: claveInvitadoVence)
        } else {
            almacen.borrar(claveInvitadoVence)
        }
    }

    /// ¿La sesión guardada sigue vigente (con al menos un minuto de margen)?
    func sesionInvitadoVigente(ahora: Date = Date()) -> String? {
        guard let actual = sesionInvitado(), let vence = Formato.fecha(actual.venceEn) else { return nil }
        return vence > ahora.addingTimeInterval(60) ? actual.id : nil
    }

    func pase(eventId: String) -> String? {
        guard let p = almacen.leerTexto(clavePase(eventId)), !p.isEmpty else { return nil }
        return p
    }

    func guardarPase(eventId: String, pase: String) {
        almacen.guardarTexto(pase, clave: clavePase(eventId))
        var indice = Set(eventosConPase())
        indice.insert(eventId)
        guardarIndicePases(Array(indice))
    }

    func borrarPase(eventId: String) {
        almacen.borrar(clavePase(eventId))
        var indice = Set(eventosConPase())
        indice.remove(eventId)
        guardarIndicePases(Array(indice))
    }

    private func eventosConPase() -> [String] {
        guard let datos = almacen.leer(claveIndicePases),
              let lista = try? JSONDecoder().decode([String].self, from: datos) else { return [] }
        return lista
    }

    private func guardarIndicePases(_ lista: [String]) {
        if let datos = try? JSONEncoder().encode(lista) {
            almacen.guardar(datos, clave: claveIndicePases)
        }
    }

    func borrarTodo() {
        for evento in eventosConPase() { almacen.borrar(clavePase(evento)) }
        almacen.borrar(claveIndicePases)
        almacen.borrar(claveInvitado)
        almacen.borrar(claveInvitadoVence)
    }
}
