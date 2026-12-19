import Foundation

// TQ4-01 (capataz de diseño, ronda 4 → 5): el cobro mostraba $558.00 (con cargos) y la pantalla de éxito decía
// «COBRADO $500.00», «Cambio: $0.00» y «Revisa el cambio». La causa está en el API: `pricing/calculate-cart` no recibe el
// canal y cotiza como WEB (con cargo por servicio), pero `taquilla/checkout` cobra como TAQUILLA, donde el comprador no
// paga cargo. La app ya mostraba el total final del servidor; lo que faltaba era hacer la cuenta del efectivo contra ese
// total y decir cuánto se devuelve. Una sola fuente de verdad: lo que devuelve `taquilla/checkout` (y de ahí salen el
// Corte y el Perfil, que leen el resumen del servidor).

/// Cuenta de cierre de una venta de taquilla contra el total FINAL que devolvió el servidor.
struct TaquillaCierreVenta: Equatable {
    /// Lo que de verdad quedó cobrado (el del servidor).
    let totalFinal: Double
    /// Efectivo que entregó la persona (según lo cotizado: un campo vacío es «exacto»). `nil` si no pagó en efectivo.
    let entregado: Double?
    /// Cambio que se debe devolver: `entregado − totalFinal` (nunca negativo). `nil` si no pagó en efectivo.
    let cambio: Double?
    /// Cuánto falta por cobrar cuando el total final salió más alto que lo que se entregó.
    let falta: Double
    /// Aviso de diferencia entre lo cotizado y lo cobrado, con lo que hay que hacer. `nil` si coinciden.
    let aviso: String?

    /// - Parameters:
    ///   - totalCotizado: el total que vio la persona en la hoja de cobro.
    ///   - totalFinal: el total que devolvió el servidor al cobrar (si llegó vacío o en cero, el cotizado).
    ///   - recibidoTexto: lo que tecleó para el efectivo («» = importe exacto, contra lo cotizado).
    static func calcular(
        metodo: TaquillaMetodoPago,
        totalCotizado: Double,
        totalFinal: Double,
        recibidoTexto: String
    ) -> TaquillaCierreVenta {
        let cotizado = TaquillaDinero.redondear2(totalCotizado)
        let final = TaquillaDinero.redondear2(totalFinal)
        let hayDiferencia = metodo != .cortesia && abs(final - cotizado) > 0.009

        guard metodo == .efectivo else {
            var aviso: String? = nil
            if hayDiferencia {
                let cual = metodo == .tarjeta ? "el cobro de la terminal de tarjeta" : "el cobro mixto"
                aviso = "El total final fue \(Formato.moneda(final)) y no \(Formato.moneda(cotizado)). "
                    + "Ajusta \(cual) a \(Formato.moneda(final))."
            }
            return TaquillaCierreVenta(totalFinal: final, entregado: nil, cambio: nil, falta: 0, aviso: aviso)
        }

        // Lo que entregó la persona se define contra lo que se le cotizó: «exacto» era $558, no $500.
        let entregado = TaquillaDinero.calcularCambio(total: cotizado, recibidoTexto: recibidoTexto).recibido
        let cambio = TaquillaDinero.redondear2(max(0, entregado - final))
        let falta = TaquillaDinero.redondear2(max(0, final - entregado))

        var aviso: String? = nil
        if hayDiferencia {
            let base = "El total final fue \(Formato.moneda(final)) y no \(Formato.moneda(cotizado)). "
            if falta > 0.009 {
                aviso = base + "Recibiste \(Formato.moneda(entregado)): faltan \(Formato.moneda(falta)) por cobrar."
            } else if cambio > 0.009 {
                aviso = base + "Recibiste \(Formato.moneda(entregado)): devuelve \(Formato.moneda(cambio))."
            } else {
                aviso = base.trimmingCharacters(in: .whitespaces)
            }
        }
        return TaquillaCierreVenta(totalFinal: final, entregado: entregado, cambio: cambio, falta: falta, aviso: aviso)
    }
}

// MARK: TQ4-05 · «Otro monto» sin nada escrito no es «exacto»

extension TaquillaDinero {

    /// El cambio que se ENSEÑA. En el efectivo normal un campo vacío significa «importe exacto» (no se pide teclear el total otra vez).
    /// Con «Otro monto» elegido y nada escrito, en cambio, todavía no se recibió nada: lo recibido es $0 y faltan $total (antes decía
    /// «Cambio $0.00», como si ya estuviera pagado). Al escribir un monto, la cuenta es la de siempre.
    static func calcularCambioVista(total: Double, recibidoTexto: String, otroMonto: Bool) -> TaquillaCambio {
        let vacio: Bool = recibidoTexto.trimmingCharacters(in: .whitespaces).isEmpty
        guard otroMonto && vacio else { return calcularCambio(total: total, recibidoTexto: recibidoTexto) }
        let t: Double = redondear2(total)
        return TaquillaCambio(total: t, recibido: 0, cambio: 0, falta: t)
    }
}

// MARK: TQ5-01 · el total que se teclea en la terminal es el que confirmó el servidor

/// Textos del total confirmado. Con tarjeta o mixto, la cifra que el cajero ve en la hoja es la de una cotización hecha
/// con el canal de taquilla y la forma de pago de la orden, repetida al abrir la hoja; nunca la de otro canal.
enum TaquillaTotalVerificado {
    static let confirmando = "Confirmando el total con el servidor…"
    static let noSePudo = "No pudimos confirmar el total con el servidor."
    static let reintentar = "Reintentar"
    static let faltaConfirmar = "Confirma el total con el servidor antes de registrar el cobro."
    static let esperaAntesDeCobrar = "Espera a que se confirme el total antes de cobrar en la terminal del banco."

    /// Lo que dice la hoja cuando el total ya está confirmado.
    static func confirmado(total: Double) -> String {
        return "Total confirmado por el servidor: " + Formato.moneda(total)
    }

    /// Lo que dice la hoja cuando el servidor confirmó una cifra distinta de la que se enseñaba.
    static func avisoDeCambio(antes: Double, ahora: Double) -> String {
        return "El servidor confirmó otro total: " + Formato.moneda(ahora) + " y no " + Formato.moneda(antes)
            + ". Cobra " + Formato.moneda(ahora) + " en la terminal."
    }
}

extension TaquillaCotizacion {
    /// El total suma algo (cargos o IVA) por encima del precio de lista menos el descuento.
    var sumaAparte: Bool {
        guard (cargos + impuestos) > 0.004 else { return false }
        return total > (subtotal - descuento) + 0.004
    }
}
