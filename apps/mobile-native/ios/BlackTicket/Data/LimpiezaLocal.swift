import Foundation

/// Lo que la app guarda en el teléfono y cuándo se borra. Gemelo de `data/LimpiezaLocal.kt` de Android.
///
/// - Los boletos y sus claves de QR viven en el Llavero (Keychain), en este teléfono y no en copias de seguridad.
/// - Las listas de la puerta (y sus claves de firma) viven en `Application Support/puerta-sinred/<cuenta>/<función>`,
///   fuera de las copias de seguridad (ver `BorradoPuerta`).
/// - Lo que no es secreto (función elegida, turno de caja, búsquedas recientes) vive en `UserDefaults`.
enum LimpiezaLocal {

    /// Al abrir la app y al volver a primer plano: quita las claves vencidas de cualquier cuenta y las listas que se
    /// quedaron sin su `meta.json`.
    static func barrerPuerta(ahoraMs: Int64 = PuertaSinRed.ahoraMs()) {
        BorradoPuerta.barrerVencidas(ahoraMs: ahoraMs)
    }

    /// La cuenta ya se eliminó en el servidor (`DELETE /auth/me` dio 200): sale de este teléfono TODO lo de esa
    /// persona. Cada paso es independiente: si uno falla, los demás se hacen igual. Los tokens se borran al final, en
    /// `SessionStore`, pase lo que pase.
    ///
    /// No borra lo que es del teléfono y no de la persona: la apariencia, el sonido, la vibración y la terminal de
    /// cobro de la taquilla.
    static func alEliminarCuenta(
        usuarioId: String?,
        cartera: AlmacenCartera,
        compra: AlmacenCompra,
        defaults: UserDefaults = .standard,
        raizPuerta: URL = BorradoPuerta.raiz(),
        carpetaTemporal: URL = FileManager.default.temporaryDirectory
    ) {
        // Puerta: lista, claves, cola, registro y la función que tenía elegida.
        BorradoPuerta.eliminarCuenta(usuarioId: usuarioId, raiz: raizPuerta)
        if let usuarioId, !usuarioId.isEmpty {
            PuertaLocal.olvidar(usuarioId: usuarioId, defaults: defaults)
        }
        // Cartera guardada (boletos con su clave de QR) y el apartado a medias de una compra.
        cartera.borrarTodo()
        compra.borrarTodo()
        // Turno de caja, última función e intento de cobro de esta cuenta; búsquedas recientes, ciudad y el evento
        // elegido del promotor.
        borrarPreferencias(de: usuarioId, defaults: defaults)
        // PDF de boletos y CSV de ventas que se habían generado.
        borrarArchivosTemporales(en: carpetaTemporal)
    }

    /// Las llaves de `UserDefaults` que son de la persona. Se reconocen por su prefijo o por terminar en su id.
    static func borrarPreferencias(de usuarioId: String?, defaults: UserDefaults) {
        for llave in defaults.dictionaryRepresentation().keys where esDeLaPersona(llave, usuarioId: usuarioId) {
            defaults.removeObject(forKey: llave)
        }
    }

    /// ¿Esta llave de `UserDefaults` se borra al eliminar la cuenta?
    /// Sí: `comprador.*`, `promotor.*`, `puerta.*.<id>` y `taquilla.*.<id>` de ese usuario, y las referencias de
    /// cobro por orden (`taquilla.ref.*`). No: `apariencia`, `equipo.*` y la terminal (`taquilla.terminal*`).
    static func esDeLaPersona(_ llave: String, usuarioId: String?) -> Bool {
        if llave.hasPrefix("comprador.") || llave.hasPrefix("promotor.") || llave.hasPrefix("taquilla.ref.") { return true }
        guard let usuarioId, !usuarioId.isEmpty else { return false }
        let deLaCuenta = llave.hasSuffix("." + usuarioId)
        return deLaCuenta && (llave.hasPrefix("taquilla.") || llave.hasPrefix("puerta."))
    }

    /// `boletos-*.pdf` y `ventas-*.csv` de la carpeta temporal.
    static func borrarArchivosTemporales(en carpeta: URL) {
        let gestor = FileManager.default
        guard let archivos = try? gestor.contentsOfDirectory(at: carpeta, includingPropertiesForKeys: nil) else { return }
        for archivo in archivos where esArchivoGenerado(archivo.lastPathComponent) {
            try? gestor.removeItem(at: archivo)
        }
    }

    static func esArchivoGenerado(_ nombre: String) -> Bool {
        (nombre.hasPrefix("boletos-") && nombre.hasSuffix(".pdf")) || (nombre.hasPrefix("ventas-") && nombre.hasSuffix(".csv"))
    }
}
