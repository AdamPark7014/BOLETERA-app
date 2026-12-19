import Foundation

// Ronda 7 del PROMOTOR (capataz R6, PR5-01): las cifras del Perfil dicen de qué están hechas.
//
// Antes el Perfil decía «29 Boletos vendidos · 13 % Del aforo vendido» y la pestaña Ventas, «12 de 60 · 20 %», y no se sabía
// por qué no cuadraban: el Perfil suma TODOS los eventos del promotor y Ventas enseña el evento elegido. Ahora cada rótulo
// lo dice: «Boletos en tus 3 eventos» y «Del aforo de todos tus eventos» (en singular con un solo evento).

extension PromotorCifrasPerfil {

    /// «Boletos en tus 3 eventos» / «Boletos en tu evento». Sin eventos todavía, el rótulo general.
    static func rotuloDeBoletos(eventos: Int) -> String {
        if eventos <= 0 { return "Boletos vendidos" }
        if eventos == 1 { return "Boletos en tu evento" }
        return "Boletos en tus \(Formato.entero(eventos)) eventos"
    }

    /// «Del aforo de todos tus eventos» / «Del aforo de tu evento». Sin eventos todavía, el rótulo general.
    static func rotuloDelAforo(eventos: Int) -> String {
        if eventos <= 0 { return "Del aforo vendido" }
        if eventos == 1 { return "Del aforo de tu evento" }
        return "Del aforo de todos tus eventos"
    }

    /// Las tres cifras del Perfil (Eventos, Boletos, Aforo) con rótulos que dicen que son la suma de todos sus eventos. Los
    /// valores son los mismos de `cifras(_:)`; solo cambian las etiquetas.
    static func cifrasDelTotal(_ lista: [PromotorEvento]?) -> [CifraPerfil] {
        let base: [CifraPerfil] = cifras(lista)
        guard let lista, base.count == 3 else { return base }
        return [
            base[0],
            CifraPerfil(valor: base[1].valor, etiqueta: rotuloDeBoletos(eventos: lista.count)),
            CifraPerfil(valor: base[2].valor, etiqueta: rotuloDelAforo(eventos: lista.count)),
        ]
    }
}
