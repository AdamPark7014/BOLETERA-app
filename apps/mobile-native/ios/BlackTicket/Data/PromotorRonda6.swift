import Foundation

// PR4-01 (capataz, ronda 4 → 5): el anillo de Entradas decía «4 personas dentro» y la misma pantalla decía
// «Entraron 4 · Salieron 1 · Adentro 3». Cuatro es lo que ENTRÓ, no lo que hay dentro. Una cifra, una palabra, y las mismas
// que Puerta → En vivo («han entrado», «Salieron», «Adentro ahora» = entraron − salieron, `ReglasPuerta.dentroCoherente`).

/// El conteo de la puerta del evento tal como lo cuenta Puerta → En vivo.
struct PromotorConteoPuerta: Equatable {
    /// Boletos escaneados al entrar (`totals.checkedIn`): lo que Puerta llama «han entrado».
    let entraron: Int
    /// Salidas de todos los días con lecturas (`door[].exits`).
    let salieron: Int
    /// Entraron menos salieron, sin bajar de 0: la misma regla de Puerta (`ReglasPuerta.dentroCoherente`).
    let adentro: Int
    /// Boletos vendidos (la base del anillo).
    let vendidos: Int
    /// `true` si el servidor mandó lecturas por día: solo entonces se sabe cuántos salieron.
    let conSalidas: Bool

    init(entraron: Int, salieron: Int, vendidos: Int, conSalidas: Bool) {
        self.entraron = max(0, entraron)
        self.salieron = max(0, salieron)
        self.adentro = ReglasPuerta.dentroCoherente(entraron: max(0, entraron), salieron: max(0, salieron))
        self.vendidos = max(0, vendidos)
        self.conSalidas = conSalidas
    }

    static func desde(totales: PromotorTotales, puerta: [PromotorDiaPuerta]) -> PromotorConteoPuerta {
        PromotorConteoPuerta(
            entraron: totales.adentro,
            salieron: puerta.reduce(0) { $0 + $1.salidas },
            vendidos: totales.vendidos,
            conSalidas: !puerta.isEmpty
        )
    }

    var porcentajeEntraron: Int { PromotorCalculo.porcentaje(entraron, de: vendidos) }
    var fraccionEntraron: Double { PromotorCalculo.fraccion(entraron, de: vendidos) }
}

extension PromotorEntradasTexto {
    /// La palabra bajo la cifra del anillo: la de Puerta → En vivo.
    static let rotuloDelAnillo = "han entrado"

    /// Lo que lee VoiceOver del anillo.
    static func descripcionDelAnillo(_ conteo: PromotorConteoPuerta) -> String {
        "\(Formato.entero(conteo.entraron)) han entrado, \(conteo.porcentajeEntraron) por ciento de los "
            + "\(Formato.entero(conteo.vendidos)) boletos vendidos."
    }
}
