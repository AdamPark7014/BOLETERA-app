import Foundation

// Reglas puras de la PUERTA de la ronda 5 del capataz (18-12-2026). Nada aquí toca la interfaz.

// MARK: PU4-01 · la hoja de «Dejar pasar»

/// PU4-01: en letra grande y con el teléfono acostado la casilla «Vi su identificación» y el nombre quedaban bajo el
/// pliegue de la hoja y «Dejar pasar» parecía apagado sin razón. Ahora la casilla vive en el pie fijo, junto al botón, y
/// si el botón está apagado, una línea dice qué falta.
enum PuertaAdmisionReglas {
    static let marcaIdentificacion = "Marca «Vi su identificación» para poder dejar pasar."
    static let escribeNombre = "Escribe el nombre del titular para poder dejar pasar."
    static let nombreEIdentificacion = "Escribe el nombre del titular y marca «Vi su identificación» para poder dejar pasar."

    /// Por qué «Dejar pasar» está apagado, en una frase; `nil` si no falta nada (o si no es un boleto que pueda pasar).
    static func motivoApagado(
        puedePasar: Bool,
        puedeConfirmar: Bool,
        identificacionVista: Bool,
        nombre: String,
        enviando: Bool
    ) -> String? {
        guard puedePasar, puedeConfirmar, !enviando else { return nil }
        let sinNombre = nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        switch (sinNombre, identificacionVista) {
        case (true, false): return nombreEIdentificacion
        case (true, true): return escribeNombre
        case (false, false): return marcaIdentificacion
        case (false, true): return nil
        }
    }

    /// El campo del nombre va en el pie fijo solo cuando el boleto no trae nombre (hay que escribirlo para poder pasar);
    /// si ya viene puesto, se corrige en el cuerpo y no le quita alto a la hoja.
    static func nombreVaEnElPie(nombreInicial: String) -> Bool {
        nombreInicial.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// Tamaños de la hoja: la que mide su contenido si cabe cómoda; si el contenido pasa de `tope` (letra grande), directo a
    /// pantalla casi completa para no esconder nada.
    static let topeDeHoja: CGFloat = 640

    static func hojaAPantallaCompleta(altoMedido: CGFloat) -> Bool {
        altoMedido + 28 > topeDeHoja
    }

    static func altoDeHoja(altoMedido: CGFloat) -> CGFloat {
        min(max(altoMedido + 28, 300), topeDeHoja)
    }
}

// MARK: PU4-04 · «Ya entró» no es un botón rojo que no hace nada

/// PU4-04: un boleto que ya entró, visto con la puerta en Entrada, se pintaba como el botón más fuerte de la hoja (rojo lleno) y no
/// hacía nada, y la acción útil (cambiar a Salida) no tenía botón. Ahora, si con el otro modo el boleto SÍ puede pasar, el botón
/// es «Cambiar a Salida» (o «Cambiar a Entrada») y cambia el modo de la puerta; si de ningún modo puede pasar (revendido, no
/// válido), queda una etiqueta de estado que no parece botón.
enum PuertaCambioDeModo {

    /// El modo al que conviene cambiar para que este boleto pase; `nil` si ya puede pasar en el actual o de ningún modo.
    static func modoSugerido(boleto: PuertaBoletoBuscado, modoActual: ModoPuerta) -> ModoPuerta? {
        if boleto.puedePasar(modo: modoActual) { return nil }
        let otro: ModoPuerta = modoActual == .entrada ? .salida : .entrada
        return boleto.puedePasar(modo: otro) ? otro : nil
    }

    /// «Cambiar a Salida», «Cambiar a Entrada».
    static func textoDelBoton(_ modo: ModoPuerta) -> String {
        "Cambiar a " + modo.etiqueta
    }
}
