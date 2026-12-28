import Foundation

/// Los favoritos de «Módulos» y su buscador: lógica pura, gemela de `data/FavoritosDeModulos.kt` en Android.
enum FavoritosDeModulos {
    /// Cuatro caben arriba sin empujar «Todos» fuera de la pantalla.
    static let maximo = 4

    /// Con tan pocos módulos no hay nada que escoger ni que buscar: van todos en grande.
    static func sonPocos(_ cuantos: Int) -> Bool { cuantos <= maximo }

    /// Lo guardado que este rol todavía puede abrir. `nil` = nunca eligió: van los primeros de su lista.
    static func elegidos(guardados: [String]?, disponibles: [String]) -> [String] {
        guard let guardados else { return Array(disponibles.prefix(maximo)) }
        var vistos: Set<String> = []
        let vigentes: [String] = guardados.filter { (id: String) -> Bool in disponibles.contains(id) && vistos.insert(id).inserted }
        return Array(vigentes.prefix(maximo))
    }

    /// Un toque al editar: lo quita, o lo agrega si todavía cabe.
    static func alternar(_ id: String, en actuales: [String]) -> [String] {
        if actuales.contains(id) { return actuales.filter { (x: String) -> Bool in x != id } }
        return actuales.count < maximo ? actuales + [id] : actuales
    }

    /// «facturacion» encuentra «Facturación»: sin acentos ni mayúsculas.
    static func coincide(_ nombre: String, con texto: String) -> Bool {
        let busca: String = plano(texto)
        return busca.isEmpty || plano(nombre).contains(busca)
    }

    private static func plano(_ t: String) -> String {
        t.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es_MX"))
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // Por cuenta: en un teléfono compartido cada quien conserva los suyos.
    private static func llave(_ cuenta: String) -> String { "modulos.favoritos." + cuenta }

    static func leer(cuenta: String, _ defaults: UserDefaults = .standard) -> [String]? {
        defaults.stringArray(forKey: llave(cuenta))
    }

    static func guardar(_ ids: [String], cuenta: String, _ defaults: UserDefaults = .standard) {
        defaults.set(ids, forKey: llave(cuenta))
    }
}
