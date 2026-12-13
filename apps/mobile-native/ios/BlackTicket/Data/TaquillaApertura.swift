import Foundation

// Reglas de la hoja «Abrir caja» (el turno de la taquilla) que no tocan la pantalla. Gemelas de `filtrarMonto`,
// `EstadoApertura` y `estadoDeApertura` de `TaquillaTurno.kt` de Android (commit 307a157): se prueban sin pantalla
// (`TaquillaAperturaTests`).

/// Lo que se escribe en el campo (cuando el teclado de la caja no cabe) pasa por las mismas reglas que el teclado de la
/// caja (`TaquillaDinero.teclear`): solo números y un punto (la coma cuenta como punto), 2 decimales, 7 enteros y sin
/// ceros a la izquierda. Lo demás se ignora.
func filtrarMonto(_ texto: String) -> String {
    var resultado = ""
    for caracter in texto {
        if caracter.isASCII, caracter.isNumber {
            resultado = TaquillaDinero.teclear(resultado, String(caracter))
        } else if caracter == "." || caracter == "," {
            resultado = TaquillaDinero.teclear(resultado, ".")
        }
    }
    return resultado
}

/// Qué se le dice a quien va a abrir el turno: cada estado tiene su propio texto, ícono y botón.
enum EstadoApertura: Equatable {
    case listo
    case abriendo
    case sinSenal
    case error
}

/// Prioridad: abriendo > sin señal > error > listo. Sin señal el botón se apaga y dice por qué; con un error el botón
/// pasa a «Reintentar».
func estadoDeApertura(abriendo: Bool, enLinea: Bool, error: String?) -> EstadoApertura {
    if abriendo { return .abriendo }
    if !enLinea { return .sinSenal }
    if error != nil { return .error }
    return .listo
}

/// Las palabras de la hoja según el estado.
enum TextosApertura {
    static let abriendo = "Abriendo el turno…"
    static let sinSenal = "Sin señal. Abrir el turno necesita conexión: el botón se activa cuando vuelva."
    static let botonSinSenal = "Sin señal: no se puede abrir"
    static let botonReintentar = "Reintentar"
    static let botonListo = "Abrir caja"
}
