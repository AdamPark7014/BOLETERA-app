import Foundation

// Ronda 8b · taquilla: contrato nuevo de `POST taquilla/checkout` (19-12-2026, sin desplegar).
//
//  - Mixto: si las partes no suman el total, el servidor ajusta el efectivo (`cashDue` = total − tarjeta) en lugar de
//    rechazar la venta cuando la tarjeta ya cobró. Solo si la tarjeta cobró de MÁS anula la orden (400 con las cifras).
//  - El checkout exige un turno ACTIVO de este cajero en esta terminal: sin él responde 400/403 con un texto en español.
//  - Los folios nuevos son `ORD-XXXX-XXXX-XXXX`: `TaquillaFolio.legible` ya los parte en bloques de 4 (ver pruebas).

// MARK: Mixto con el efectivo ajustado por el servidor

enum TaquillaMixtoAjustado {

    /// El efectivo que el servidor dejó por recibir, solo si es un cobro mixto y NO coincide con lo que se tecleó. `nil` si
    /// coincide, si no es mixto o si el servidor no mandó `cashDue` (una API anterior).
    static func efectivoAjustado(metodo: TaquillaMetodoPago, tecleado: Double?, cashDue: Double?) -> Double? {
        guard metodo == .mixto, let cashDue else { return nil }
        let debido: Double = TaquillaDinero.redondear2(max(0, cashDue))
        let escrito: Double = TaquillaDinero.redondear2(max(0, tecleado ?? 0))
        if abs(debido - escrito) <= 0.009 { return nil }
        return debido
    }

    /// El cambio de un mixto: el que calculó el servidor (con `cashDue`), solo si es mayor que cero. En un mixto sin ajuste
    /// no hay cambio.
    static func cambio(metodo: TaquillaMetodoPago, servidor: Double?) -> Double? {
        guard metodo == .mixto, let servidor, servidor > 0.009 else { return nil }
        return TaquillaDinero.redondear2(servidor)
    }

    /// «El efectivo a recibir quedó en $480.00. Devuelve $20.00 de cambio.» / «… Faltan $30.00 por recibir en efectivo.»
    static func texto(efectivoAjustado: Double, tecleado: Double?, cambio: Double?) -> String {
        var texto: String = "El efectivo a recibir quedó en " + Formato.moneda(efectivoAjustado) + "."
        let escrito: Double = TaquillaDinero.redondear2(max(0, tecleado ?? 0))
        if let cambio, cambio > 0.009 {
            texto += " Devuelve " + Formato.moneda(cambio) + " de cambio."
        } else if efectivoAjustado - escrito > 0.009 {
            texto += " Faltan " + Formato.moneda(TaquillaDinero.redondear2(efectivoAjustado - escrito)) + " por recibir en efectivo."
        }
        return texto
    }

    /// Junta dos avisos con un espacio, sin renglones vacíos ni espacios de más.
    static func unir(_ primero: String?, _ segundo: String?) -> String? {
        let partes: [String] = [primero, segundo].compactMap { (t: String?) -> String? in
            guard let t else { return nil }
            let limpio: String = t.trimmingCharacters(in: .whitespacesAndNewlines)
            return limpio.isEmpty ? nil : limpio
        }
        if partes.isEmpty { return nil }
        return partes.joined(separator: " ")
    }
}

// MARK: Sin turno activo

enum TaquillaTurnoPerdido {
    /// Lo que se le dice a la persona cuando el servidor no reconoce un turno activo suyo en esta caja.
    static let texto = "No hay un turno activo en esta caja. Abre turno para cobrar."
    /// El botón que lleva a abrir turno.
    static let boton = "Abrir turno"
}

extension TaquillaErrores {

    /// `POST taquilla/checkout` exige un turno ACTIVO, de este cajero y de esta terminal (taquilla-pos.service.ts ~l.283-291):
    /// - 400 «Abre tu turno en esta terminal antes de vender.»: no existe o es de otra terminal.
    /// - 400 «El turno está cerrado. Abre uno nuevo para vender.»
    /// - 403 «Ese turno es de otro cajero.»
    static func turnoSinActivo(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        let texto: String = api.mensajeServidor ?? ""
        switch api.codigo {
        case 400:
            return texto.range(of: "Abre tu turno en esta terminal", options: .caseInsensitive) != nil
                || texto.range(of: "El turno está cerrado", options: .caseInsensitive) != nil
        case 403:
            return texto.range(of: "Ese turno es de otro cajero", options: .caseInsensitive) != nil
        default:
            return false
        }
    }

    /// El turno guardado ya no sirve en el servidor: no existe («Session not found») o no hay uno activo de este cajero.
    static func turnoPerdido(_ error: Error) -> Bool {
        return turnoNoExiste(error) || turnoSinActivo(error)
    }
}
