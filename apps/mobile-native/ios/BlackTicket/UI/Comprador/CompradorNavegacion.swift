import Observation
import SwiftUI

/// Pestañas del comprador.
enum CompradorPestana: String, Hashable, CaseIterable {
    case inicio, buscar, boletos, perfil
}

/// Estado compartido entre las pestañas del comprador: cuál está abierta y qué hay que refrescar
/// cuando otra pestaña cambió algo (por ejemplo, una compra nueva o un boleto transferido).
@MainActor
@Observable
final class CompradorNavegacion {
    var pestana: CompradorPestana = .inicio

    /// Sube cada vez que Boletos debe volver a pedir la cartera (después de pagar, transferir o revender).
    private(set) var versionBoletos = 0

    /// Folio de una orden recién pagada: Boletos la abre al aparecer.
    var ordenParaAbrir: String?

    /// Cambia a Boletos y avisa que hay que recargar. `publicId` opcional: abre esa orden.
    func irABoletos(abrirOrden publicId: String? = nil) {
        ordenParaAbrir = publicId
        versionBoletos += 1
        pestana = .boletos
    }

    /// Los boletos de la cuenta y sus anuncios de reventa: los lee una sola vez la raíz y los usan Inicio («Tu boleto
    /// de hoy»), la insignia de Boletos y las cifras del Perfil. `ventas` es `nil` mientras no se sepa.
    private(set) var carteras: [Wallet] = []
    private(set) var ventas: [ReventaMiVenta]?
    /// Ya se leyó la cartera al menos una vez: antes de eso las cifras del Perfil no se enseñan.
    private(set) var cuentaCargada = false

    /// Vuelve a pedir la cartera y las ventas. Un fallo no molesta: se quedan los datos de la vez anterior.
    func refrescarCuenta(api: ApiComprador) async {
        if let resultado = try? await api.cargarCartera() {
            carteras = resultado.carteras
            cuentaCargada = true
        }
        if api.api.tieneSesion {
            if let datos: Data = try? await api.api.get("resale/mine") {
                ventas = ReventaMisVentasParser.ventas(datos)
            }
        } else {
            ventas = []
        }
    }

    /// Id de un evento que Boletos debe abrir al aparecer («Tu boleto de hoy» en Inicio).
    var eventoParaAbrir: String?

    /// Cambia a Boletos y abre los boletos de ese evento.
    func irABoletos(abrirEvento eventoId: String) {
        eventoParaAbrir = eventoId
        versionBoletos += 1
        pestana = .boletos
    }

    /// Pide recargar Boletos sin cambiar de pestaña.
    func boletosCambiaron() {
        versionBoletos += 1
    }

    // MARK: Versión mínima de la app

    /// Lo que dice `app/config` de esta versión. Sin señal o con una respuesta rara queda en `.ok`: los boletos guardados siguen sirviendo.
    private(set) var versionDeApp: EstadoDeVersion = .ok
    /// La versión nueva cuyo aviso suave ya se cerró (no vuelve por ella; una más nueva sí avisa).
    private(set) var avisoDeVersionCerrado: String? = UserDefaults.standard.string(forKey: "aviso_version_cerrado")
    @ObservationIgnored private var versionComprobadaEn: Date?

    /// Una vez cada 30 min como mucho; si la última no se pudo leer (sin señal) se vuelve a intentar enseguida.
    func comprobarVersion(api: ApiComprador, ahora: Date = Date()) async {
        guard VersionDeApp.tocaPreguntar(ultima: versionComprobadaEn, ahora: ahora) else { return }
        guard let estado = await api.estadoDeVersion() else { return }
        versionDeApp = estado
        versionComprobadaEn = ahora
    }

    /// Cierra el aviso suave de esa versión nueva.
    func cerrarAvisoDeVersion(_ version: String?) {
        let clave: String = version ?? "?"
        avisoDeVersionCerrado = clave
        UserDefaults.standard.set(clave, forKey: "aviso_version_cerrado")
    }
}
