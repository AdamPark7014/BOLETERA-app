import Foundation

/// Lo que la ficha con el recinto en 3D y «Desde tu asiento» dicen con palabras y números. Puro, sin pantalla: sale de datos
/// reales de la API (ofertas, zonas del mapa, asientos); lo que no existe no se inventa, se calla.
enum FichaTresD {

    /// «17,599»: con comas de miles, igual en cualquier teléfono (no depende de la región del sistema).
    private static func miles(_ n: Int) -> String {
        let formato = NumberFormatter()
        formato.locale = Locale(identifier: "es_MX")
        formato.numberStyle = .decimal
        return formato.string(from: NSNumber(value: n)) ?? String(n)
    }

    /// «74 zonas · 17,599 asientos». Sin asientos conocidos (el mapa solo trae zonas) queda «74 zonas»; sin zonas, `nil`.
    static func conteo(zonas: Int, asientos: Int) -> String? {
        guard zonas > 0 else { return nil }
        let zonasTexto: String = zonas == 1 ? "1 zona" : "\(miles(zonas)) zonas"
        guard asientos > 0 else { return zonasTexto }
        let asientosTexto: String = asientos == 1 ? "1 asiento" : "\(miles(asientos)) asientos"
        return zonasTexto + " · " + asientosTexto
    }

    /// El precio final (con cargos e IVA) más bajo y más alto de las zonas que todavía tienen lugares. `nil` si no hay ninguna.
    static func rangoDePrecios(_ ofertas: [Oferta]) -> (desde: Double, hasta: Double)? {
        var precios: [Double] = []
        for oferta in ofertas where !oferta.agotada {
            let precio: Double = CompradorLogica.totalVisible(oferta, cantidad: 1)
            if precio.isFinite, precio > 0 { precios.append(precio) }
        }
        guard let minimo = precios.min(), let maximo = precios.max() else { return nil }
        return (minimo, maximo)
    }

    /// «Asiento 27» para el botón del vecino; sin número conocido, «Asiento anterior» / «Asiento siguiente».
    static func etiquetaDeVecino(numero: String?, paso: Int) -> String {
        let limpio: String = (numero ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !limpio.isEmpty { return "Asiento " + limpio }
        return paso < 0 ? "Asiento anterior" : "Asiento siguiente"
    }

    /// «Platea · Fila C · Asiento 28» (con palco: «Palco 3 · Fila A · Asiento 2»).
    static func tituloDeAsiento(zona: String, palco: Int, fila: String, numero: String) -> String {
        let lugar: String = descripcionDeAsiento(palco: palco, fila: fila, numero: numero)
        let nombre: String = zona.trimmingCharacters(in: .whitespacesAndNewlines)
        if nombre.isEmpty { return lugar }
        return lugar.isEmpty ? nombre : nombre + " · " + lugar
    }

    /// «67 disponibles» (o «1 disponible»); `nil` si el API no dijo cuántos quedan o ya no queda ninguno.
    static func disponibles(_ restantes: Int?) -> String? {
        guard let restantes, restantes > 0 else { return nil }
        return restantes == 1 ? "1 disponible" : "\(miles(restantes)) disponibles"
    }

    /// El texto del botón de la barra de abajo de la ficha cuando todavía no hay zona: «Elegir lugares» (o «Elegir otra» si la zona
    /// que se tocó está agotada). El «desde $…» va aparte, a su izquierda.
    static func botonDeElegir(zonaAgotada: String?) -> String {
        let zona: String = (zonaAgotada ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return zona.isEmpty ? "Elegir lugares" : "Elegir otra"
    }

    /// Lo que va a la izquierda del botón: «desde» y el precio, o la zona agotada («Platea sin lugares»).
    static func apoyoDeElegir(zonaAgotada: String?, desde: Double?) -> (arriba: String, abajo: String?)? {
        let zona: String = (zonaAgotada ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !zona.isEmpty { return (zona + " sin lugares", nil) }
        guard let desde, desde > 0 else { return nil }
        return ("desde", PrecioFicha.texto(desde))
    }
}

/// Un asiento tal como lo dice el panel de «Desde tu asiento».
struct InfoDeAsientoVista: Equatable {
    let id: String
    let zona: String
    let fila: String
    let numero: String
    let palco: Int
    /// Precio final de un boleto (con cargos e IVA).
    let precio: Double?
    let disponibles: Int?
    let elegido: Bool

    var titulo: String { FichaTresD.tituloDeAsiento(zona: zona, palco: palco, fila: fila, numero: numero) }
}
