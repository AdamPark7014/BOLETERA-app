import Foundation

// Palabras que no se contradicen entre pantallas (Reportes, hoja de analítica de un evento).
//
// La hoja de analítica mide VENTAS DEL PERIODO (hoy, 7 días…) y «Ocupación por zona» mide TODO lo vendido del evento. Sin
// decirlo, un evento a 48 de 48 podía decir «Vendido $0»: las dos cosas eran ciertas y juntas parecían un error. Aquí viven
// los textos, para probarlos sin pantalla.

enum NegAnaliticaTextos {

    /// «Vendido · hoy», «Vendido · 7 días»: el periodo va en la cifra, no solo en el subtítulo de la hoja (corto: la tarjeta
    /// es de media pantalla).
    static func tituloVendido(_ periodo: AdminPeriodo) -> String { "Vendido · \(periodo.titulo.lowercased())" }

    /// «Boletos · hoy», «Boletos · 7 días».
    static func tituloBoletos(_ periodo: AdminPeriodo) -> String { "Boletos · \(periodo.titulo.lowercased())" }

    /// Encabezado de las barras por zona: es el total del evento, no el del periodo.
    static let tituloOcupacion = "Ocupación por zona · total del evento"

    /// «hoy», «en los últimos 7 días».
    static func frase(_ periodo: AdminPeriodo) -> String {
        switch periodo {
        case .hoy: return "hoy"
        case .sieteDias: return "en los últimos 7 días"
        case .treintaDias: return "en los últimos 30 días"
        }
    }

    /// El aviso de «sin ventas». Si las zonas dicen que ya hay boletos vendidos de antes, lo dice y manda a verlos, para que
    /// «$0» y «48 de 48» no parezcan un error.
    static func avisoSinVentas(periodo: AdminPeriodo, boletosYaVendidos: Int) -> String {
        if boletosYaVendidos > 0 {
            let antes: String = boletosYaVendidos == 1
                ? "El boleto que ya se vendió aparece"
                : "Los \(Formato.entero(boletosYaVendidos)) boletos que ya se vendieron aparecen"
            return "Sin ventas \(frase(periodo)). \(antes) en la ocupación por zona, de abajo."
        }
        return "Todavía no hay ventas de este evento \(frase(periodo))."
    }

    /// Lo vendido en total según las zonas (suma de `vendidos`); 0 mientras no cargan.
    static func boletosVendidosEnZonas(_ zonas: [NegOcupacionZona]) -> Int {
        var suma: Int = 0
        for z in zonas { suma += max(0, z.vendidos) }
        return suma
    }
}
