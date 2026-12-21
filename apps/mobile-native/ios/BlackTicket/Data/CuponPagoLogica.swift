import Foundation

/// El código de descuento en la pantalla de pago: cuentas y textos puros, sin pantalla. La decisión de fondo (qué se manda, qué se
/// dice y cuándo un cupón «no descuenta») vive en `CuponLogica`; esto solo une el cupón con la clave de la cotización y con lo
/// que se enseña, para que cualquier piel del pago lo reutilice.
enum CuponPagoLogica {

    /// Lo que se agrega a la clave de la cotización: vacío sin cupón; con cupón, `|promo:CODIGO`. Así un total que se pidió sin
    /// el cupón (o con otro) nunca se toma por el de este.
    static func sufijoDeClave(_ codigo: String?) -> String {
        guard let limpio = CuponLogica.limpio(codigo) else { return "" }
        return "|promo:" + limpio.uppercased()
    }

    /// La clave completa de una cotización: tipos elegidos + cupón.
    static func clave(seleccion: [String: Int], codigo: String?) -> String {
        CheckoutLogica.claveSeleccion(seleccion) + sufijoDeClave(codigo)
    }

    /// «Código VERANO aplicado. El total ya lo incluye.»
    static func textoAplicado(_ codigo: String) -> String {
        "Código \(codigo) aplicado. El total ya lo incluye."
    }

    /// Lo que escribe la persona, listo para validar: sin espacios de más y en mayúsculas (los códigos no distinguen).
    static func paraValidar(_ escrito: String) -> String? {
        CuponLogica.limpio(escrito)?.uppercased()
    }
}
