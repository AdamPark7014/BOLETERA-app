import Foundation
import Observation

// Guardados con el corazón (API `me/favorites`). Gemelo de `data/Favoritos.kt` y del modelo de guardados de `MainActivity.kt`
// (Android). Antes vivían solo en el teléfono; ahora son de la cuenta y viajan con ella.
//
// Este archivo tiene la parte pura (leer la lista, armar la fusión inicial, llevar la cuenta de los cambios hechos sin señal) y
// el modelo que la usa. El corazón funciona SIN cuenta (se guarda en el teléfono) y, al entrar, lo guardado se funde con la cuenta.

/// Un evento guardado, con lo justo para enseñarlo sin pedir el catálogo completo.
struct Guardado: Equatable, Identifiable {
    let eventId: String
    let slug: String
    let titulo: String
    let imagen: String?
    let inicio: String?
    /// Estado del evento en el API (PUBLISHED, CANCELLED…); `nil` si no lo manda.
    let estado: String?
    let recinto: String?
    let ciudad: String?
    let guardadoEn: String?
    /// Zona horaria IANA del evento (`event.timezone`): la hora se lee en ella. `nil`: la de México.
    var zonaHorariaId: String? = nil

    var id: String { eventId }
    var cancelado: Bool { estado?.uppercased() == "CANCELLED" }
}

enum ReglasDeGuardados {
    /// Tope del API para la fusión inicial (`PUT me/favorites`).
    static let tope = 200

    private static func texto(_ o: [String: Any], _ llave: String) -> String? {
        guard let t = (o[llave] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
        return t
    }

    /// `GET me/favorites` o `PUT me/favorites` → `{items:[{eventId,savedAt,event:{…}}]}`. Lo mal formado se omite, no rompe la lista.
    static func parsear(_ datos: Data) -> [Guardado] {
        guard let raiz = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let items = raiz["items"] as? [[String: Any]] else { return [] }
        return items.compactMap { (item: [String: Any]) -> Guardado? in
            guard let e = item["event"] as? [String: Any] else { return nil }
            guard let id = texto(item, "eventId") ?? texto(e, "id") else { return nil }
            guard let titulo = texto(e, "title") else { return nil }
            return Guardado(
                eventId: id,
                slug: texto(e, "slug") ?? id,
                titulo: titulo,
                imagen: texto(e, "image"),
                inicio: texto(e, "startsAt"),
                estado: texto(e, "status"),
                recinto: texto(e, "venue"),
                ciudad: texto(e, "city"),
                guardadoEn: texto(item, "savedAt"),
                zonaHorariaId: texto(e, "timezone")
            )
        }
    }

    /// Cuerpo de la fusión que se manda UNA vez al entrar: lo que ya se había guardado en este teléfono (sin repetidos, hasta el tope).
    static func cuerpoDeFusion(_ ids: [String]) -> [String: Any] {
        var vistos = Set<String>()
        var unicos: [String] = []
        for id in ids {
            let limpio = id.trimmingCharacters(in: .whitespacesAndNewlines)
            if limpio.isEmpty || vistos.contains(limpio) { continue }
            vistos.insert(limpio)
            unicos.append(limpio)
        }
        return ["eventIds": Array(unicos.prefix(tope))]
    }

    /// Pendientes sin señal: «+id» = falta guardarlo en la cuenta, «-id» = falta quitarlo. Un cambio nuevo del mismo evento cancela
    /// al anterior (guardar y quitar sin señal no manda nada).
    static func pendientesTras(_ pendientes: Set<String>, eventId: String, guardar: Bool) -> Set<String> {
        let contrario: String = (guardar ? "-" : "+") + eventId
        let propio: String = (guardar ? "+" : "-") + eventId
        var nuevo = pendientes
        if nuevo.contains(contrario) {
            nuevo.remove(contrario)
        } else {
            nuevo.insert(propio)
        }
        return nuevo
    }

    /// Lo que muestra el corazón mientras hay cambios sin mandar: la lista de la cuenta con los pendientes encima.
    static func idsConPendientes(_ delServidor: Set<String>, _ pendientes: Set<String>) -> Set<String> {
        var ids = delServidor
        for p in pendientes {
            let id = String(p.dropFirst())
            if p.hasPrefix("+") {
                ids.insert(id)
            } else if p.hasPrefix("-") {
                ids.remove(id)
            }
        }
        return ids
    }

    /// Etiqueta de la fila: «Cancelado», «Ya pasó» o nada (entonces va la fecha). Una sola, para que lo importante se lea primero.
    static func etiquetaDeEstado(_ g: Guardado, ahora: Date) -> String? {
        if g.cancelado { return "Cancelado" }
        if let inicio = Formato.fecha(g.inicio), inicio < ahora { return "Ya pasó" }
        return nil
    }
}

/// Dónde se guarda lo del corazón en el teléfono. Las llaves empiezan con `comprador.`: salen del teléfono al eliminar la cuenta
/// (`LimpiezaLocal.esDeLaPersona`).
enum AlmacenDeGuardados {
    static let llaveIds = "comprador.guardados"
    static let llavePendientes = "comprador.guardados.pend"
    static func llaveDeFusion(usuario: String) -> String { "comprador.guardados.fusion.\(usuario)" }
}

/// Lo que se ve en la pantalla «Guardados».
struct EstadoDeGuardados: Equatable {
    var items: [Guardado] = []
    var cargado = false
    var cargando = false
    var error: String?
    var sinSenal = false
}

/// El corazón de toda la app del comprador: una sola fuente de verdad, leída por la ficha, las tarjetas y la pantalla «Guardados».
@MainActor
@Observable
final class GuardadosModelo {
    /// Compartido: la ficha, las tarjetas y el Perfil lo leen sin que nadie tenga que pasárselo.
    static let compartido = GuardadosModelo()

    /// Ids con el corazón encendido: lo de la cuenta más lo que se tocó sin señal y aún no se manda.
    private(set) var ids: Set<String>
    private(set) var lista = EstadoDeGuardados()

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var sincronizando = false

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        self.ids = Set(defaults.stringArray(forKey: AlmacenDeGuardados.llaveIds) ?? [])
    }

    func estaGuardado(_ eventId: String) -> Bool { ids.contains(eventId) }

    private var pendientes: Set<String> {
        get { Set(defaults.stringArray(forKey: AlmacenDeGuardados.llavePendientes) ?? []) }
        set { defaults.set(Array(newValue).sorted(), forKey: AlmacenDeGuardados.llavePendientes) }
    }

    private func guardarIds() {
        defaults.set(Array(ids).sorted(), forKey: AlmacenDeGuardados.llaveIds)
    }

    /// Un toque en el corazón: cambia al instante en el teléfono y se manda a la cuenta (sin cuenta o sin señal queda pendiente).
    func alternar(_ eventId: String, api: ApiComprador) {
        guard !eventId.isEmpty else { return }
        let guardar = !ids.contains(eventId)
        if guardar { ids.insert(eventId) } else { ids.remove(eventId) }
        guardarIds()
        pendientes = ReglasDeGuardados.pendientesTras(pendientes, eventId: eventId, guardar: guardar)
        // Quitarlo de la pantalla «Guardados» al instante; si es nuevo se completa al sincronizar.
        if !guardar { lista.items.removeAll { (g: Guardado) -> Bool in g.eventId == eventId } }
        Haptica.toque(.light)
        Task { await mandarPendientes(api: api) }
    }

    /// Manda lo pendiente de uno en uno, en orden. Un error de red se queda para después; uno definitivo (4xx menos 401/408/429) se descarta.
    private func mandarPendientes(api: ApiComprador) async {
        guard api.api.tieneSesion else { return }
        for p in pendientes.sorted() {
            let id = String(p.dropFirst())
            let ruta = "me/favorites/\(ApiComprador.segmento(id))"
            do {
                if p.hasPrefix("+") {
                    _ = try await api.api.post(ruta)
                } else {
                    _ = try await api.api.delete(ruta)
                }
                pendientes = pendientes.subtracting([p])
            } catch {
                if esCancelacion(error) { return }
                let codigo: Int = (error as? ApiError)?.codigo ?? 0
                let definitivo: Bool = (400...499).contains(codigo) && codigo != 401 && codigo != 408 && codigo != 429
                if definitivo { pendientes = pendientes.subtracting([p]) } else { return }
            }
        }
    }

    /// Pone al día los guardados con la cuenta: manda lo pendiente y baja la lista. La primera vez en esta cuenta funde lo que ya
    /// estaba guardado en el teléfono (`PUT`); después solo lee (`GET`), así lo quitado en otro teléfono no regresa.
    func sincronizar(api: ApiComprador, usuarioId: String?) async {
        guard api.api.tieneSesion, let usuarioId, !usuarioId.isEmpty, !sincronizando else { return }
        sincronizando = true
        defer { sincronizando = false }
        if !lista.cargado { lista.cargando = true; lista.error = nil }
        do {
            await mandarPendientes(api: api)
            let llave = AlmacenDeGuardados.llaveDeFusion(usuario: usuarioId)
            let datos: Data
            if !defaults.bool(forKey: llave) {
                let locales = ReglasDeGuardados.idsConPendientes(ids, pendientes)
                datos = try await api.api.put("me/favorites", json: ReglasDeGuardados.cuerpoDeFusion(Array(locales).sorted()))
                defaults.set(true, forKey: llave)
            } else {
                datos = try await api.api.get("me/favorites")
            }
            let items = ReglasDeGuardados.parsear(datos)
            let nuevos = ReglasDeGuardados.idsConPendientes(Set(items.map { (g: Guardado) -> String in g.eventId }), pendientes)
            ids = nuevos
            guardarIds()
            lista = EstadoDeGuardados(items: items.filter { (g: Guardado) -> Bool in nuevos.contains(g.eventId) }, cargado: true)
        } catch {
            if esCancelacion(error) { lista.cargando = false; return }
            lista.cargando = false
            // Con lista a la vista un fallo no la tapa: se queda lo que había.
            lista.error = lista.items.isEmpty ? mensajeDe(error) : nil
            lista.sinSenal = (error as? ApiError)?.esSinSenal ?? false
        }
    }

    /// Cierre de sesión: los guardados son de la cuenta, y otra persona que entre en este teléfono no debe ver los de la anterior.
    func olvidar() {
        ids = []
        lista = EstadoDeGuardados()
        defaults.removeObject(forKey: AlmacenDeGuardados.llaveIds)
        defaults.removeObject(forKey: AlmacenDeGuardados.llavePendientes)
    }
}
