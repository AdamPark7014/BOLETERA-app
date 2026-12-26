import Foundation
import Observation

/// Los gustos de la persona, guardados solo en este teléfono y por cuenta: quien entre después con otra no ve los de la anterior. La llave
/// empieza con `comprador.`, así que `LimpiezaLocal` la borra al eliminar la cuenta.
@MainActor
@Observable
final class GustosModelo {
    static let compartido = GustosModelo()

    /// `nil` mientras no se sabe de qué cuenta son.
    private(set) var gustos: V4Gustos?
    /// La cartelera que bajó Inicio: de ella salen los gustos que se ofrecen.
    var cartelera: [EventoCatalogo] = []
    /// Evento → «Sigues a …» (`GET me/follows/events`). Sin red se queda con lo último.
    private(set) var deSeguidos: [String: String] = [:]

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var llave: String?

    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    func abrir(usuarioId: String?) {
        let nueva: String = "comprador.gustos." + (usuarioId ?? "invitado")
        if nueva == llave { return }
        llave = nueva
        deSeguidos = [:]
        gustos = V4GustosLogica.deDatos(defaults.data(forKey: nueva))
    }

    func cambiar(_ cambio: (V4Gustos) -> V4Gustos) {
        guard let llave, let actual = gustos else { return }
        let nuevo: V4Gustos = cambio(actual)
        if nuevo == actual { return }
        gustos = nuevo
        defaults.set(V4GustosLogica.aDatos(nuevo), forKey: llave)
    }

    func visto(_ evento: EventoCatalogo) {
        cambiar { (g: V4Gustos) -> V4Gustos in V4GustosLogica.conVisto(g, evento, ahora: Date()) }
    }

    /// Vuelve a cero sin preguntar otra vez «¿Qué te gusta ver?». Boletos, guardados y a quién sigue no se tocan.
    func borrar() {
        cambiar { (g: V4Gustos) -> V4Gustos in
            var limpio = V4Gustos()
            limpio.encendidas = g.encendidas
            limpio.apagadas = g.apagadas
            limpio.preguntado = true
            return limpio
        }
    }

    func cargarSeguidos(api: ApiComprador) async {
        guard api.api.tieneSesion else { return }
        // «Para ti» sale con lo demás si esto falla; no es un error que la persona deba resolver.
        guard let fechas = try? await api.fechasDeSeguidos() else { return }
        var nuevos: [String: String] = [:]
        for f in fechas { nuevos[f.id] = f.porque.map { (n: String) -> String in "Sigues a \(n)" } ?? "Sigues a quien lo organiza" }
        deSeguidos = nuevos
    }

    var ofrecidos: [V4GustoConFoto] { V4GustosLogica.gustosDeLaCartelera(cartelera) }

    var tocaPreguntar: Bool {
        #if DEBUG
        // Los recorridos de captura entran con una cuenta nueva cada vez: solo el de «¿Qué te gusta ver?» la quiere ver.
        if defaults.bool(forKey: "BT_SIN_PRIMERA_VEZ") { return false }
        #endif
        guard let gustos else { return false }
        return V4GustosLogica.tocaPreguntar(gustos, cartelera)
    }

    func paraTi(_ eventos: [EventoCatalogo], carteras: [Wallet], ahora: Date) -> [V4ParaTi] {
        guard let gustos else { return [] }
        let compras: [(id: String, titulo: String)] = carteras.map { (w: Wallet) -> (id: String, titulo: String) in (w.event.id, w.event.title) }
        var nombres: [String: String] = [:]
        for g in GuardadosModelo.compartido.lista.items { nombres[g.eventId] = g.titulo }
        for e in cartelera { nombres[e.id] = e.title }
        let guardados: [(id: String, titulo: String)] = GuardadosModelo.compartido.ids.sorted()
            .compactMap { (id: String) -> (id: String, titulo: String)? in nombres[id].map { (t: String) -> (id: String, titulo: String) in (id, t) } }
        let senales = V4SenalesDeGusto(
            compras: V4GustosLogica.antecedentes(compras, cartelera: cartelera, gustos: gustos),
            guardados: V4GustosLogica.antecedentes(guardados, cartelera: cartelera, gustos: gustos),
            deSeguidos: deSeguidos)
        return V4GustosLogica.paraTi(eventos, gustos: gustos, senales: senales, ahora: ahora)
    }
}
