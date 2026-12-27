import Foundation

// Ronda 7 de la PUERTA (capataz R6): reglas puras de lo que se lee en el veredicto, en la hoja de admisión, en las cifras de
// En vivo y en los textos que dicen «teléfono». Todo se prueba sin pantalla (`PuertaRonda7Tests`).

// MARK: PU3-06 · «SIN SEÑAL» se lee antes que «PASE»

/// Lo que dice la cabecera de un veredicto PASE: la palabra grande y, debajo, una segunda línea.
struct CabeceraDePase: Equatable {
    let palabra: String
    let segunda: String?
}

extension PresentacionPase {
    /// Con el código SIN poder comprobar (tono ámbar) el titular dice la ACCIÓN y que no se confirmó: «PASA SIN CONFIRMAR»
    /// (o «SALE SIN CONFIRMAR»), y debajo «SIN SEÑAL» como dato (PU6-03). Antes la palabra gigante era «SIN SEÑAL», la misma de
    /// un aviso que pide REPETIR el escaneo: dos órdenes opuestas con el mismo titular. En todo lo demás nada cambia: con
    /// señal, «PASE»; con el código comprobado, «PASE» y debajo «SIN SEÑAL» como dato.
    var cabecera: CabeceraDePase {
        if tono == .ambar, let sub = subpalabra {
            return CabeceraDePase(palabra: titularSinConfirmar, segunda: sub)
        }
        return CabeceraDePase(palabra: palabra, segunda: subpalabra)
    }

    /// «PASA SIN CONFIRMAR» / «SALE SIN CONFIRMAR» / «REINGRESA SIN CONFIRMAR» según la palabra de la acción.
    private var titularSinConfirmar: String {
        switch palabra {
        case AccionPuerta.salida.titulo: return SinSenalPuerta.titularSinConfirmar(.salida)
        case AccionPuerta.reingreso.titulo: return SinSenalPuerta.titularSinConfirmar(.reingreso)
        default: return SinSenalPuerta.titularSinConfirmar(.entrada)
        }
    }
}

extension PalabraDeVeredicto {
    /// La palabra más larga de lo que se pinta GRANDE en este veredicto (de ella depende el tamaño). Para un pase sin poder
    /// comprobar es la del titular nuevo («CONFIRMAR»); para un aviso de sin señal, «ESCANEO» (de «REPITE EL ESCANEO»).
    static func masLarga(veredicto: VeredictoPuerta) -> String {
        let completo: String = titular(veredicto: veredicto)
        let palabras: [String] = completo.split(separator: " ").map { (parte: Substring) -> String in String(parte) }
        return palabras.max(by: { (a: String, b: String) -> Bool in a.count < b.count }) ?? completo
    }

    /// El titular completo que se pinta grande, para medir la palabra de una sola línea en una tableta.
    static func titular(veredicto: VeredictoPuerta) -> String {
        if let presentacion = veredicto.presentacionDePase { return presentacion.cabecera.palabra }
        if case .aviso(let aviso) = veredicto.resultado { return SinSenalPuerta.cabecera(de: aviso).palabra }
        return titular(veredicto.resultado)
    }
}

// MARK: PU4-09 · «este iPad», no «el teléfono»

extension PuertaFormatos {
    /// Cambia «teléfono» por el aparato real en los textos de la lista sin señal: en un iPad dice «la lista de este iPad», no
    /// «la lista del teléfono» (PU4-09). `aparato` es lo que devuelve `TextosSalida.aparatoActual()` («teléfono» o «iPad»).
    static func delAparato(_ texto: String, aparato: String) -> String {
        if aparato.isEmpty || aparato == "teléfono" { return texto }
        var resultado: String = texto
        let cambios: [(String, String)] = [
            ("la lista del teléfono", "la lista de este \(aparato)"),
            ("validando en el teléfono", "validando en este \(aparato)"),
            ("de este teléfono", "de este \(aparato)"),
            ("en este teléfono", "en este \(aparato)"),
            ("en el teléfono", "en este \(aparato)"),
        ]
        for cambio in cambios {
            resultado = resultado.replacingOccurrences(of: cambio.0, with: cambio.1)
        }
        return resultado
    }
}

// MARK: PU5-02 · de dónde sale el número de «Adentro ahora»

extension PuertaFormatos {
    /// La aclaración bajo «Adentro ahora». El número que se ve es lo que dice el servidor MÁS lo que este aparato ya hizo y aún
    /// no se refleja allá: si ambos coinciden no hay nada que aclarar; si hay escaneos por enviar se dice (`notaDeAdentro`); si
    /// el aparato suma o resta algo que el servidor todavía no cuenta, se dice con las dos cifras para que nadie piense que una
    /// pantalla miente (PU5-02): «El servidor cuenta 3. Este teléfono suma 2 que aún se confirman.»
    static func notaDeAlcance(mostrado: Int, servidor: Int, porEnviar: Int, aparato: String = "teléfono") -> String? {
        if let envio = notaDeAdentro(porEnviar: porEnviar) { return delAparato(envio, aparato: aparato) }
        if mostrado == servidor { return nil }
        let diferencia: Int = abs(mostrado - servidor)
        let verbo: String = mostrado > servidor ? "suma" : "resta"
        return "El servidor cuenta \(Formato.entero(servidor)). Este \(aparato) \(verbo) \(Formato.entero(diferencia)) que aún se confirman."
    }
}

// MARK: PU5-01 y PU5-03 · la hoja de admisión

extension PuertaAdmisionReglas {
    /// Lo que dice la línea de estado del pie cuando ya se puede dejar pasar (en vez de desaparecer y mover la casilla).
    static let listoParaPasar = "Listo: ya puedes dejar pasar."

    /// ¿«Cancelar» y la acción principal van lado a lado en el pie? Siempre con el teléfono acostado; con el teléfono derecho
    /// solo si el boleto NO puede pasar y la letra es normal (la acción es «Cambiar a Salida» o una etiqueta de estado, no
    /// necesita el ancho completo). Un boleto sin nombre registrado (`puedeConfirmar` falso) solo lleva «Cancelar».
    static func botonesLadoALado(
        telefonoAcostado: Bool, puedeConfirmar: Bool, puedePasar: Bool, letraGrande: Bool
    ) -> Bool {
        guard puedeConfirmar else { return false }
        if telefonoAcostado { return true }
        return !puedePasar && !letraGrande
    }

    /// El texto más largo que puede ocupar esa línea en esta hoja: el pie reserva su alto para que NO cambie al marcar la
    /// casilla (antes la línea desaparecía y la casilla bajaba ~24 pt bajo el dedo, PU5-03).
    static func textoMasLargo(nombreEnPie: Bool) -> String {
        let candidatos: [String] = nombreEnPie
            ? [nombreEIdentificacion, escribeNombre, marcaIdentificacion, listoParaPasar]
            : [marcaIdentificacion, listoParaPasar]
        return candidatos.max(by: { (a: String, b: String) -> Bool in a.count < b.count }) ?? marcaIdentificacion
    }
}

// MARK: PU5-05 y PU4-12 · identificadores estables para el capturador

/// Los `accessibilityIdentifier` que usa el capturador en la puerta. Un solo lugar: la vista y las pruebas leen de aquí.
enum PuertaIdentificadores {
    static let modoEntrada = "puerta.modo.entrada"
    static let modoSalida = "puerta.modo.salida"
    /// Solo en la versión de pruebas (`#if DEBUG`): el campo de demostración, su botón y el que lo oculta.
    static let demoCampo = "puerta.demo.campo"
    static let demoProbar = "puerta.demo.probar"
    static let demoOcultar = "puerta.demo.ocultar"

    static func selectorDeModo(_ modo: ModoPuerta) -> String {
        modo == .entrada ? modoEntrada : modoSalida
    }
}
