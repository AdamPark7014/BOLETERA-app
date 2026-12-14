import Foundation

/// Llamadas de los abonos de temporada (`season/*`). Gemelas de `BuyerApi.kt` de Android: la organización, el catálogo, la
/// compra, el estado del pago, el pago de prueba y «Mis abonos». La regla de negocio vive en el API.
extension ApiComprador {

    /// Slug de la organización para pedir sus abonos. Primero `tenant/current` (lo que hace la web); si no responde, la
    /// organización del primer evento de la cartelera. `nil` = el API respondió pero no dice cuál es; si las dos llamadas
    /// fallan por red, se lanza el error (así la pantalla dice «sin señal» y no «no hay abonos»).
    func slugDeOrganizacion() async throws -> String? {
        var fallo: Error?
        var tenant: Data?
        do {
            tenant = try await api.get("tenant/current", auth: false)
        } catch {
            if esCancelacion(error) { throw error }
            fallo = error
        }
        if let slug = Abonos.slugDeTenant(tenant) { return slug }
        var eventos: Data?
        do {
            eventos = try await api.get("discovery/events", consulta: ["limit": "1"], auth: false)
        } catch {
            if esCancelacion(error) { throw error }
            if fallo == nil { fallo = error }
        }
        if let slug = Abonos.slugDeEventos(eventos) { return slug }
        if tenant == nil, eventos == nil, let fallo { throw fallo }
        return nil
    }

    /// `GET season/public/:orgSlug` (sin sesión).
    func abonosPublicos(slug: String) async throws -> CatalogoAbonos {
        try await api.get("season/public/\(Self.segmento(slug))", auth: false, como: CatalogoAbonos.self)
    }

    /// Métodos de pago que el cobro tiene encendidos (`payments/config`). `nil` si no se pudo leer: se ofrecen los tres.
    func metodosDePagoDeAbonos() async -> [String]? {
        let config: RespuestaConfigPago? = try? await api.get("payments/config", auth: false, como: RespuestaConfigPago.self)
        return config?.methods
    }

    /// `POST season/checkout`: crea la compra. La cantidad va siempre entre 1 y 10.
    func comprarAbono(abonoId: String, cantidad: Int, metodo: String) async throws -> CompraAbono {
        let cuerpo: [String: Any] = [
            "seasonPassId": abonoId,
            "quantity": Abonos.acotarCantidad(cantidad),
            "paymentMethod": metodo,
        ]
        return try await api.post("season/checkout", json: cuerpo, como: CompraAbono.self)
    }

    /// `GET season/checkout/:publicId`: cómo va el pago (con sesión, solo el propio). No trae la dirección del banco.
    func compraDeAbono(publicId: String) async throws -> CompraAbono {
        try await api.get("season/checkout/\(Self.segmento(publicId))", como: CompraAbono.self)
    }

    /// `POST season/checkout/:publicId/demo-confirm`: solo existe en modo demo; fuera de demo el API responde 404.
    func simularPagoDeAbono(publicId: String) async throws {
        _ = try await api.post("season/checkout/\(Self.segmento(publicId))/demo-confirm", json: [:])
    }

    /// `GET season/mine`: compras ya pagadas.
    func misAbonos() async throws -> [AbonoComprado] {
        try await api.get("season/mine", como: RespuestaMisAbonos.self).compras
    }
}
