import Foundation

// Reglas puras de la PUERTA para la ronda 5 del capataz (ronda 3 de iOS): formatos de texto, cierre del veredicto,
// franja de claves y aviso al cerrar sesión. Nada aquí toca la interfaz ni el reloj: todo recibe la hora y la zona.

// MARK: Textos con «·» (PU3-07)

/// Formato de textos de la puerta: «4:08 p. m. · Arena Ciudad» nunca deja el «·» al inicio ni al final de un renglón, y
/// una hora se escribe de UNA sola manera («9:41 p. m.»).
enum PuertaFormatos {
    static let separador = "·"

    /// Parte «a · b · c» en datos sueltos: sin vacíos y sin un «·» pegado a los lados («4:08 p. m. ·» → «4:08 p. m.»).
    static func partes(_ texto: String) -> [String] {
        texto.components(separatedBy: separador)
            .map { (p: String) -> String in p.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { (p: String) -> Bool in !p.isEmpty }
    }

    /// Los datos de un renglón unidos con « · ». Nunca empieza ni termina con «·».
    static func renglon(_ partes: [String]) -> String {
        partes.joined(separator: " " + separador + " ")
    }

    /// Las formas de acomodar los datos, de la más compacta a la más abierta: todo en un renglón; los dos primeros y el
    /// resto; el primero y el resto; un dato por renglón. La pantalla escoge la primera que cabe: en ninguna queda un
    /// «·» solo al inicio o al final de un renglón, porque cada renglón se arma con `renglon`.
    static func disposiciones(_ datos: [String]) -> [[[String]]] {
        if datos.count <= 1 { return [[datos]] }
        var opciones: [[[String]]] = [[datos]]
        if datos.count > 3 {
            opciones.append([Array(datos.prefix(2)), Array(datos.dropFirst(2))])
        }
        if datos.count > 2 {
            opciones.append([Array(datos.prefix(1)), Array(datos.dropFirst(1))])
        }
        opciones.append(datos.map { (d: String) -> [String] in [d] })
        return opciones
    }

    // MARK: Hora

    private static let patronDeHora = "(\\d{1,2}:\\d{2})\\s*([AaPp])\\.?\\s*[Mm]\\.?(?![A-Za-zÁÉÍÓÚáéíóúÑñ])"

    /// Escribe toda hora de 12 h como «9:41 p. m.» (con espacios que no se parten): el servidor manda «p.m.», «pm» o
    /// «PM» y la app «p. m.»; en el mismo veredicto no pueden verse dos formatos.
    static func unificarHoras(_ texto: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: patronDeHora, options: []) else { return texto }
        let origen = texto as NSString
        var resultado = ""
        var cursor = 0
        let coincidencias = regex.matches(in: texto, options: [], range: NSRange(location: 0, length: origen.length))
        for coincidencia in coincidencias {
            let antes = NSRange(location: cursor, length: coincidencia.range.location - cursor)
            resultado += origen.substring(with: antes)
            let hora = origen.substring(with: coincidencia.range(at: 1))
            let letra = origen.substring(with: coincidencia.range(at: 2)).lowercased()
            resultado += hora + ReglasPuerta.espacioFijo + letra + ".\u{00A0}m."
            cursor = coincidencia.range.location + coincidencia.range.length
        }
        resultado += origen.substring(from: cursor)
        return resultado
    }

    // MARK: Correo (PU3-10)

    /// Parte un correo en lo de antes de la «@» y el dominio CON la «@» («ana» / «@correo.com»): así, cuando no cabe en un
    /// renglón, se parte en la arroba y nunca a media palabra. `nil` si no parece un correo.
    static func partirCorreo(_ correo: String) -> (local: String, dominio: String)? {
        let limpio = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let arroba = limpio.firstIndex(of: "@") else { return nil }
        let local = String(limpio[limpio.startIndex..<arroba])
        let dominio = String(limpio[arroba..<limpio.endIndex])
        if local.isEmpty || dominio.count < 2 { return nil }
        return (local: local, dominio: dominio)
    }
}

// MARK: En vivo (PU3-13)

extension PuertaFormatos {
    /// El título del grupo de cifras del Perfil: dice que son de esta sesión y de este aparato, no del evento (el conteo de
    /// En vivo es de todo el evento y por eso sus números son otros). `aparato` es «teléfono» o «iPad».
    static func tituloDeSesion(aparato: String) -> String {
        "Esta sesión · este \(aparato)"
    }

    /// La aclaración bajo «Adentro ahora» cuando este teléfono tiene escaneos sin enviar: el número ya los incluye. `nil` si
    /// no hay ninguno (nada que aclarar).
    static func notaDeAdentro(porEnviar: Int) -> String? {
        if porEnviar <= 0 { return nil }
        if porEnviar == 1 { return "Incluye 1 escaneo de este teléfono por enviar." }
        return "Incluye \(Formato.entero(porEnviar)) escaneos de este teléfono por enviar."
    }
}

extension PuertaEnVivo {
    /// Hubo al menos una entrada en los últimos 10 minutos: sin eso la gráfica sale vacía y no se pinta.
    var hayMovimientoReciente: Bool {
        porMinuto.contains(where: { (cantidad: Int) -> Bool in cantidad > 0 })
    }
}

// MARK: Cierre del veredicto (PU3-05)

enum CierreDeVeredicto {
    /// Cuánto tarda en cerrarse solo el veredicto. `base` es lo que pide la regla del resultado (`nil` = rechazo o aviso:
    /// esperan el toque). Con VoiceOver activo o «reducir movimiento» nunca se cierra solo: quien lo usa necesita el
    /// tiempo que quiera para oírlo o leerlo.
    static func segundos(base: Double?, voiceOverActivo: Bool, reducirMovimiento: Bool) -> Double? {
        guard let segundos = base else { return nil }
        if voiceOverActivo || reducirMovimiento { return nil }
        return segundos
    }

    /// La pista de abajo del veredicto: si se cierra solo lo dice; si espera el toque, también.
    static func pista(cierraSolo: Bool) -> String {
        cierraSolo ? "Se cierra solo · toca para seguir" : "Toca para cerrar"
    }
}

// MARK: Franja de claves (PU3-09)

enum FranjaDeClaves {
    /// El aviso callado de por qué la lista sin señal no trae claves de firma. Solo cuando de verdad faltan por descargar:
    /// si la función ya empezó o es hoy, la app las está pidiendo y el aviso se contradiría con «Función de hoy».
    /// - `motivo`: lo que dijo el servidor al bajar la lista (`NOT_EVENT_DAY`…).
    /// - `inicioMs`: cuándo empieza la función (`nil` si no se sabe).
    static func texto(motivo: String?, inicioMs: Int64?, ahoraMs: Int64, zona: TimeZone = .current) -> String? {
        guard let motivoDado = motivo?.uppercased() else { return nil }
        if motivoDado == "NOT_EVENT_DAY" {
            if let inicio = inicioMs, esHoyOYaEmpezo(inicioMs: inicio, ahoraMs: ahoraMs, zona: zona) { return nil }
            return "Aún no está lista la lista sin señal: se descarga el día del evento."
        }
        return PuertaSinRed.avisoDeClaves(motivoDado)
    }

    static func esHoyOYaEmpezo(inicioMs: Int64, ahoraMs: Int64, zona: TimeZone) -> Bool {
        if inicioMs <= ahoraMs { return true }
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = zona
        let inicio = Date(timeIntervalSince1970: Double(inicioMs) / 1000)
        let ahora = Date(timeIntervalSince1970: Double(ahoraMs) / 1000)
        return calendario.isDate(inicio, inSameDayAs: ahora)
    }
}

// MARK: Cerrar sesión (PU3-16)

extension ReglasPuerta {
    /// Lo que se agrega a «¿Cerrar sesión?»: cuántos escaneos siguen sin enviar y, aunque no haya ninguno, que no se
    /// pierde nada («Todo lo escaneado ya se envió»). Con la lista sin señal en el aparato, también que se borra al salir.
    /// `nil` solo si no hay cola ni lista: no hay nada que decir.
    static func avisoDeCierreConCola(pendientes: Int, hayLista: Bool, aparato: String) -> String? {
        if let aviso = avisoDeCierre(pendientes: pendientes, hayLista: hayLista, aparato: aparato) {
            if pendientes == 0 { return "Todo lo escaneado ya se envió. " + aviso }
            return aviso
        }
        return nil
    }
}
