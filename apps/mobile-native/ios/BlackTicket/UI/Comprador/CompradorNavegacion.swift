import Observation
import SwiftUI

/// Pestañas del comprador.
enum CompradorPestana: String, Hashable, CaseIterable {
    case inicio, buscar, boletos, perfil
}

/// Qué debe abrir Boletos, además del boleto, cuando se llega desde Inicio.
enum AccionAlAbrirBoleto: Hashable {
    /// Solo el QR del boleto.
    case verQR
    /// El QR y, encima, la hoja «Agregar al calendario» de siempre.
    case calendario
    /// El QR y, encima, la hoja «Transferir» de siempre (si el boleto se puede transferir).
    case transferir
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
            if let datos: Data = try? await api.api.get("orders/mine") {
                propiedad = OrdenesCuentaParser.leer(datos)
            }
        } else {
            ventas = []
        }
    }

    /// Id de un evento que Boletos debe abrir al aparecer («Tu boleto de hoy» en Inicio).
    var eventoParaAbrir: String?

    /// El boleto concreto que Boletos debe abrir (el QR de ese boleto) y lo que se hace al abrirlo: «Abrir QR» de Inicio.
    var boletoParaAbrir: String?
    var accionParaAbrir: AccionAlAbrirBoleto?

    /// Cambia a Boletos y abre los boletos de ese evento.
    func irABoletos(abrirEvento eventoId: String) {
        eventoParaAbrir = eventoId
        boletoParaAbrir = nil
        accionParaAbrir = nil
        versionBoletos += 1
        pestana = .boletos
    }

    /// Cambia a Boletos y abre el QR de ESE boleto, con la hoja de `accion` si se pide. Funciona sin señal: Boletos arranca con la
    /// cartera que Inicio ya tiene (la última que se leyó, de la red o de la copia del teléfono).
    func irABoletos(abrirEvento eventoId: String, boleto boletoId: String?, accion: AccionAlAbrirBoleto = .verQR) {
        eventoParaAbrir = eventoId
        boletoParaAbrir = boletoId
        accionParaAbrir = boletoId == nil ? nil : accion
        versionBoletos += 1
        pestana = .boletos
    }

    /// Qué boletos son de órdenes de la cuenta (`orders/mine`): con ello Inicio sabe si «Transferir» aplica a un boleto. Vacía hasta
    /// que se lee; sin esa información el boleto se da por propio (la pantalla del boleto vuelve a decidir con su mensaje de siempre).
    private(set) var propiedad: PropiedadBoletos = .vacia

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
