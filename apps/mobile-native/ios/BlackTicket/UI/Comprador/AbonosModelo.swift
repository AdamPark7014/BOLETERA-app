import Foundation
import Observation

/// Las dos pestañas de «Abonos de temporada».
enum AbonosPestana: Int, CaseIterable, Hashable {
    case aLaVenta
    case misAbonos

    var titulo: String {
        switch self {
        case .aLaVenta: return "A la venta"
        case .misAbonos: return "Mis abonos"
        }
    }
}

/// Lógica de pantalla de los abonos del comprador. No decide precios ni existencias: llama al API y guarda lo que contesta.
/// Gemela de `AbonosControl.kt` de Android. Un 401 cierra la sesión (lo hace `ApiClient`: la app vuelve a Entrar con
/// «Tu sesión venció»); aquí solo se deja de insistir y no se enseña ningún error encima.
@MainActor
@Observable
final class AbonosModelo {

    // MARK: Venta

    /// Cargando el catálogo por primera vez.
    private(set) var cargando = true
    private(set) var falla: FalloAbonos?
    /// El API respondió, pero no dijo de qué organización son los abonos.
    private(set) var sinOrganizacion = false
    private(set) var catalogo: CatalogoAbonos?
    /// Métodos que el cobro tiene encendidos y que aceptan los abonos.
    private(set) var metodos: [String] = Abonos.metodos(configurados: nil)

    // MARK: Mis abonos

    private(set) var misAbonos: [AbonoComprado]?
    private(set) var errorMis: FalloAbonos?

    // MARK: Lo que elige la persona

    var pestana: AbonosPestana = .aLaVenta
    private(set) var elegidoId: String?
    private(set) var cantidad = Abonos.cantidadMin
    private(set) var metodoElegido = "CARD"

    // MARK: Compra y pago

    private(set) var comprando = false
    private(set) var errorCompra: String?
    /// Al ponerlo, «Abonos» empuja la pantalla de pago de esa compra.
    var irAPago: String?
    private(set) var pago = PagoAbono()

    /// Se pregunta una vez; la organización de la app no cambia mientras está abierta.
    @ObservationIgnored private var slugOrganizacion: String?

    // MARK: Lo que se ve

    var abonos: [Abono] { catalogo?.abonos ?? [] }

    /// Igual que la web: queda elegido el que se tocó si aún se puede comprar, o el primero que se puede.
    var elegido: Abono? {
        if let id = elegidoId,
           let abono = abonos.first(where: { (a: Abono) -> Bool in a.id == id && !a.agotado }) {
            return abono
        }
        return Abonos.abonoInicial(abonos)
    }

    /// El método elegido si el cobro lo ofrece; si no, el primero que ofrece.
    var metodo: String {
        metodos.contains(metodoElegido) ? metodoElegido : (metodos.first ?? "CARD")
    }

    var total: Double {
        guard let elegido else { return 0 }
        return Abonos.total(precioUnitario: elegido.precio, cantidad: cantidad)
    }

    var puedeQuitar: Bool { cantidad > Abonos.cantidadMin }
    var puedeAgregar: Bool { cantidad < Abonos.cantidadMax }

    // MARK: Elegir

    /// Otro abono, otra cuenta: se empieza en 1.
    func elegir(_ abono: Abono) {
        guard !abono.agotado else { return }
        if abono.id != elegido?.id { cantidad = Abonos.cantidadMin }
        elegidoId = abono.id
        errorCompra = nil
    }

    func cambiarCantidad(_ delta: Int) {
        cantidad = Abonos.acotarCantidad(cantidad + delta)
        errorCompra = nil
    }

    func elegirMetodo(_ nuevo: String) {
        metodoElegido = nuevo
        errorCompra = nil
    }

    // MARK: Cargar

    /// Abre «Abonos de temporada»: la venta. Con datos ya a la vista se vuelve a pedir en silencio (las existencias
    /// cambian) y no se enseña el esqueleto; `forzar` («Reintentar») empieza de cero. «Mis abonos» se pide aparte.
    func cargar(api: ApiComprador, forzar: Bool = false) async {
        let enSilencio: Bool = !forzar && catalogo != nil
        if !enSilencio {
            cargando = true
            falla = nil
            sinOrganizacion = false
        }
        do {
            let slugLeido: String?
            if let guardado = slugOrganizacion {
                slugLeido = guardado
            } else {
                slugLeido = try await api.slugDeOrganizacion()
                slugOrganizacion = slugLeido
            }
            guard let slug = slugLeido else {
                if !enSilencio {
                    cargando = false
                    sinOrganizacion = true
                }
                return
            }
            let nuevo: CatalogoAbonos = try await api.abonosPublicos(slug: slug)
            let configurados: [String]? = await api.metodosDePagoDeAbonos()
            aplicar(nuevo, metodosConfigurados: configurados)
        } catch {
            // La pantalla salió (o se abrió otra encima): al volver se pide de nuevo.
            if esCancelacion(error) { return }
            // Con datos a la vista, un fallo al refrescar no los tapa con un error.
            if !enSilencio {
                cargando = false
                falla = FalloAbonos.de(error)
            }
        }
    }

    /// Deja a la vista un catálogo ya leído, con los métodos que el cobro tiene encendidos.
    func aplicar(_ nuevo: CatalogoAbonos, metodosConfigurados: [String]?) {
        catalogo = nuevo
        metodos = Abonos.metodos(configurados: metodosConfigurados)
        cargando = false
        falla = nil
        sinOrganizacion = false
    }

    func cargarMisAbonos(api: ApiComprador) async {
        errorMis = nil
        do {
            misAbonos = try await api.misAbonos()
        } catch {
            if esCancelacion(error) { return }
            // Un 401 ya cerró la sesión (lo hace `ApiClient`): no se enseña un error encima de la pantalla de Entrar.
            errorMis = FalloAbonos.de(error)
        }
    }

    // MARK: Comprar

    /// Crea la compra; si sale bien, `irAPago` lleva a la pantalla de pago. Un doble toque no la repite.
    func comprar(api: ApiComprador) async {
        guard !comprando, let abono = elegido else { return }
        comprando = true
        errorCompra = nil
        defer { comprando = false }
        do {
            let compra: CompraAbono = try await api.comprarAbono(abonoId: abono.id, cantidad: cantidad, metodo: metodo)
            iniciarPago(compra)
            Haptica.toque(.medium)
            irAPago = compra.publicId
        } catch {
            if esCancelacion(error) { return }
            let fallo = FalloAbonos.de(error)
            // Un 401 ya cerró la sesión: la app vuelve a Entrar.
            if fallo.esSinSesion { return }
            errorCompra = FalloAbonos.mensajeDeCompra(error)
            Haptica.error()
        }
    }

    // MARK: Pago

    /// Empieza a seguir el pago de una compra recién creada.
    func iniciarPago(_ compra: CompraAbono) {
        pago = PagoAbono(publicId: compra.publicId, compra: compra)
    }

    /// Pregunta al API cómo va el pago. La pantalla la llama cada 4 s mientras está a la vista y esté pendiente.
    /// Cuando el pago queda acreditado, «Mis abonos» se vuelve a pedir.
    func refrescarPago(api: ApiComprador, publicId: String) async {
        if pago.publicId != publicId {
            // Se abrió un pago que no es el último creado (por ejemplo, al volver a abrir el enlace).
            pago = PagoAbono(publicId: publicId, cargando: true)
        }
        do {
            let nueva: CompraAbono = try await api.compraDeAbono(publicId: publicId)
            let antes: CompraAbono? = pago.compra
            let compra: CompraAbono = Abonos.combinar(previa: antes, nueva: nueva)
            pago.publicId = publicId
            pago.compra = compra
            pago.cargando = false
            pago.error = nil
            if compra.estado == .pagada, antes?.estado != .pagada {
                Haptica.exito()
                await cargarMisAbonos(api: api)
            }
        } catch {
            if esCancelacion(error) { return }
            pago.cargando = false
            pago.error = FalloAbonos.de(error)
        }
    }

    /// La dirección del banco, UNA sola vez por compra y solo con tarjeta real; `nil` si no toca abrir nada.
    func urlDelBancoPorAbrir() -> URL? {
        guard let compra = pago.compra, !pago.bancoAbierto, compra.estado == .pendiente,
              let url = Abonos.urlDelBanco(compra) else { return nil }
        pago.bancoAbierto = true
        return url
    }

    /// Solo en modo demo: el API da el pago por recibido y se vuelve a leer el estado.
    func simularPago(api: ApiComprador) async {
        guard let id = pago.publicId, !pago.simulando else { return }
        pago.simulando = true
        pago.errorSimular = nil
        do {
            try await api.simularPagoDeAbono(publicId: id)
            pago.simulando = false
            await refrescarPago(api: api, publicId: id)
        } catch {
            pago.simulando = false
            if esCancelacion(error) { return }
            // Un 401 ya cerró la sesión: no se enseña nada encima.
            if FalloAbonos.de(error).esSinSesion { return }
            pago.errorSimular = FalloAbonos.mensajeDeSimulacion(error)
        }
    }

    /// Sale de la pantalla de pago. El pago se queda guardado hasta la siguiente compra: así la pantalla no se vacía
    /// mientras se cierra.
    func cerrarPago() {
        irAPago = nil
    }

    /// «Ver mis abonos»: vuelve a la lista y abre esa pestaña.
    func verMisAbonos() {
        irAPago = nil
        pestana = .misAbonos
    }
}
