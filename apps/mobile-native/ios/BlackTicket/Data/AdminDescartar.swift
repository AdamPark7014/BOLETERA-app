import Foundation

// Avisos antes de perder lo escrito (paridad con Android, 751a2540). La regla vive aquí, sin pantalla: ¿hay algo escrito que se
// perdería al cerrar?, y qué se le dice a quien cierra. Las hojas solo preguntan y pintan.

enum AdminDescartar {
    static let titulo = "¿Descartar lo que escribiste?"
    static let mensaje = "Si cierras ahora, lo que llenaste se pierde."
    static let accion = "Descartar"

    /// Invitar o dar de alta a alguien: ¿hay algo escrito? Un espacio en blanco no cuenta; el rol elegido tampoco por sí solo
    /// (no es texto que alguien tuvo que teclear).
    static func hayAlgoEscrito(_ b: AdminMiembroBorrador) -> Bool {
        [b.nombre, b.apellido, b.correo].contains { (t: String) -> Bool in
            !t.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    /// Mientras la hoja trabaja (enviando) tampoco se cierra de un deslizón.
    static func bloqueaElDeslizon(hayAlgo: Bool, trabajando: Bool) -> Bool { hayAlgo || trabajando }

    /// «Listo» en los ajustes de una zona solo cierra la hoja: el nivel, el color y la protección quedan en el borrador del
    /// teléfono, no en el servidor. Si hay cambios sin guardar, la hoja lo dice y ofrece guardar.
    static let ajustesDeZonaSinGuardar = "Estos cambios quedan en el borrador de este teléfono. Guárdalos para que no se pierdan."

    static func ajustesDeZonaPidenGuardar(mapaSinGuardar: Bool, zonaExiste: Bool) -> Bool { mapaSinGuardar && zonaExiste }
}
