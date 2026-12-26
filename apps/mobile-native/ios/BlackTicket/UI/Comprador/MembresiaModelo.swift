import Foundation
import Observation

/// Lógica de pantalla de la membresía. Gemela de `MembresiaControl.kt` (Android) y hermana de `AbonosModelo`: no decide precios ni cupos, y
/// el pago pasa por el mismo camino. Un 401 cierra la sesión en `ApiClient`; aquí solo se deja de insistir.
@MainActor
@Observable
final class MembresiaModelo {
    private(set) var cargando = true
    private(set) var falla: FalloAbonos?
    /// `nil` = todavía no se lee; vacía = no hay planes a la venta.
    private(set) var planes: [PlanDeMembresia]?
    private(set) var mias: MisMembresias?
    private(set) var metodos: [String] = Abonos.metodos(configurados: nil)

    private(set) var elegidoId: String?
    private(set) var metodoElegido = "CARD"

    private(set) var comprando = false
    private(set) var errorCompra: String?
    /// Al ponerlo se empuja la pantalla de pago de esa compra.
    var irAPago: String?
    private(set) var pago = PagoAbono()

    @ObservationIgnored private var slugOrganizacion: String?

    var plan: PlanDeMembresia? { Membresias.elegido(planes ?? [], id: elegidoId, mias) }
    var sePuedePagar: Bool { plan.map { (p: PlanDeMembresia) -> Bool in Membresias.situacion(p, mias).sePuedePagar } ?? false }
    var metodo: String { metodos.contains(metodoElegido) ? metodoElegido : (metodos.first ?? "CARD") }

    func elegir(_ plan: PlanDeMembresia) {
        elegidoId = plan.id
        errorCompra = nil
    }

    func elegirMetodo(_ nuevo: String) {
        metodoElegido = nuevo
        errorCompra = nil
    }

    /// Con planes a la vista se vuelve a pedir en silencio; `forzar` («Reintentar») empieza de cero.
    func cargar(api: ApiComprador, forzar: Bool = false) async {
        let enSilencio: Bool = !forzar && planes != nil
        if !enSilencio {
            cargando = true
            falla = nil
        }
        do {
            if slugOrganizacion == nil { slugOrganizacion = try await api.slugDeOrganizacion() }
            var nuevos: [PlanDeMembresia] = []
            if let slug = slugOrganizacion { nuevos = try await api.planesDeMembresia(slug: slug) }
            // Lo propio dice qué plan está vigente: si no se puede leer, los planes se enseñan igual y el API pone el límite al comprar.
            let propias: MisMembresias? = try? await api.misMembresias()
            let configurados: [String]? = await api.metodosDePagoDeAbonos()
            if Task.isCancelled { return }
            aplicar(planes: nuevos, mias: propias ?? mias, metodosConfigurados: configurados)
        } catch {
            if esCancelacion(error) || enSilencio { return }
            cargando = false
            falla = FalloAbonos.de(error)
        }
    }

    /// Deja a la vista unos planes ya leídos.
    func aplicar(planes nuevos: [PlanDeMembresia], mias propias: MisMembresias?, metodosConfigurados: [String]?) {
        planes = nuevos
        mias = propias
        metodos = Abonos.metodos(configurados: metodosConfigurados)
        cargando = false
        falla = nil
    }

    /// Crea la compra; si sale bien, `irAPago` lleva a la pantalla de pago. Un doble toque no la repite.
    func comprar(api: ApiComprador) async {
        guard !comprando, sePuedePagar, let plan else { return }
        comprando = true
        errorCompra = nil
        defer { comprando = false }
        do {
            let compra: CompraAbono = try await api.comprarMembresia(planId: plan.id, metodo: metodo)
            pago = PagoAbono(publicId: compra.publicId, compra: compra)
            irAPago = compra.publicId
        } catch {
            if esCancelacion(error) || FalloAbonos.de(error).esSinSesion { return }
            errorCompra = FalloAbonos.mensajeDeCompra(error)
            Haptica.error()
        }
    }

    func refrescarPago(api: ApiComprador, publicId: String) async {
        if pago.publicId != publicId { pago = PagoAbono(publicId: publicId, cargando: true) }
        do {
            let nueva: CompraAbono = try await api.compraDeMembresia(publicId: publicId)
            let antes: CompraAbono? = pago.compra
            let compra: CompraAbono = Abonos.combinar(previa: antes, nueva: nueva)
            pago.compra = compra
            pago.cargando = false
            pago.error = nil
            if compra.estado == .pagada, antes?.estado != .pagada {
                Haptica.exito()
                await cargar(api: api)
            }
        } catch {
            if esCancelacion(error) { return }
            pago.cargando = false
            pago.error = FalloAbonos.de(error)
        }
    }

    /// La dirección del banco, UNA sola vez por compra y solo con tarjeta real; `nil` si no toca abrir nada.
    func urlDelBancoPorAbrir() -> URL? {
        guard let compra = pago.compra, !pago.bancoAbierto, compra.estado == .pendiente, let url = Abonos.urlDelBanco(compra) else { return nil }
        pago.bancoAbierto = true
        return url
    }

    /// Solo en modo demo: el API da el pago por recibido y se vuelve a leer el estado.
    func simularPago(api: ApiComprador) async {
        guard let id = pago.publicId, !pago.simulando else { return }
        pago.simulando = true
        pago.errorSimular = nil
        do {
            try await api.simularPagoDeMembresia(publicId: id)
            pago.simulando = false
            await refrescarPago(api: api, publicId: id)
        } catch {
            pago.simulando = false
            if esCancelacion(error) || FalloAbonos.de(error).esSinSesion { return }
            pago.errorSimular = FalloAbonos.mensajeDeSimulacion(error)
        }
    }
}
