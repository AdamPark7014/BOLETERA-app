import Foundation
@testable import BlackTicket

/// Un recinto de mentira con la misma forma que el `snapshotData` del API: escenario arriba, dos niveles, una platea
/// con tres filas de cinco asientos, un palco con dos asientos, una pista sin asientos (con polígono dibujado) y una
/// sección sin nada que dibujar. Los números están pensados para que las cuentas de las pruebas salgan a mano.
/// Gemelo de `MapaDePrueba.kt` de Android.
enum MapaDePrueba {
    static let paso: Double = 22

    static func asiento(
        _ id: String, fila: String, numero: Int, x: Double, y: Double, palco: Int = 0, restringido: Bool = false
    ) -> [String: Any] {
        var a: [String: Any] = ["id": id, "x": x, "y": y, "row": fila, "label": "\(fila)-\(numero)"]
        if palco > 0 { a["metadata"] = ["box": palco] }
        if restringido { a["visibility"] = ["restrictedView": true] }
        return a
    }

    /// `filas` filas de `porFila` asientos, la primera en (x0, y0); cada fila 38 unidades más abajo.
    static func asientos(prefijo: String, filas: Int, porFila: Int, x0: Double, y0: Double) -> [[String: Any]] {
        let letras: [Character] = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
        var lista: [[String: Any]] = []
        for f in 0..<filas {
            let letra = String(letras[f])
            for n in 1...porFila {
                lista.append(asiento(
                    "\(prefijo)-\(letra)-\(n)", fila: letra, numero: n,
                    x: x0 + Double(n - 1) * paso, y: y0 + Double(f) * 38
                ))
            }
        }
        return lista
    }

    static func seccion(_ slug: String, _ nombre: String, nivel: String, asientos: [[String: Any]]? = nil) -> [String: Any] {
        var s: [String: Any] = [
            "id": "sec-\(slug)", "name": nombre, "slug": slug, "levelId": nivel,
            "seatPitch": paso, "rowPitch": 38.0,
        ]
        if let asientos { s["seats"] = asientos }
        return s
    }

    static func snapshot(tipoEscenario: String = "stage", conEscenario: Bool = true) -> [String: Any] {
        let platea = seccion("platea-1", "Platea 1", nivel: "n1", asientos: asientos(prefijo: "p1", filas: 3, porFila: 5, x0: 100, y0: 300))
        let palco = seccion("palco-1", "Palco 1", nivel: "n2", asientos: [
            asiento("pa-P-1", fila: "P", numero: 1, x: 400, y: 150, palco: 1, restringido: true),
            asiento("pa-P-2", fila: "P", numero: 2, x: 422, y: 150, palco: 1),
        ])
        var pista = seccion("pista", "Pista general", nivel: "n1")
        pista["capacity"] = 500
        let puntos: [[Double]] = [[100, 120], [300, 120], [300, 240], [100, 240]]
        pista["shape"] = ["points": puntos]
        let vacia = seccion("sin-forma", "Sin forma", nivel: "n1")
        var venue: [String: Any] = [
            "levels": [
                ["id": "n1", "name": "Nivel 1", "zIndex": 0] as [String: Any],
                ["id": "n2", "name": "Nivel 2", "zIndex": 1] as [String: Any],
            ],
        ]
        if conEscenario {
            venue["stage"] = ["x": 100.0, "y": 20.0, "width": 200.0, "depth": 60.0, "kind": tipoEscenario] as [String: Any]
        }
        return ["venue": venue, "sections": [platea, palco, pista, vacia]]
    }

    static func mapa(_ tipoEscenario: String = "stage") -> MapaRecinto {
        guard let m = parseMapaRecinto(snapshot(tipoEscenario: tipoEscenario)) else {
            fatalError("El mapa de prueba no se pudo leer")
        }
        return m
    }

    /// La ficha completa del API (`discovery/events/{slug}`) con el mapa adentro, como texto JSON.
    static func fichaJSON(conMapa: Bool = true, comoTexto: Bool = false, conOfertas: Bool = false) -> Data {
        var ficha: [String: Any] = [
            "id": "ev_1", "slug": "evento-prueba", "title": "Evento de prueba",
            "startsAt": "2026-12-12T21:00:00.000Z", "venueName": "Foro", "city": "Puebla",
            "minPriceAllIn": 450.0, "currency": "MXN", "offers": [] as [Any],
        ]
        if conOfertas {
            ficha["offers"] = [
                ofertaJSON("platea-1", "Platea 1", precio: 1800, quedan: 12),
                ofertaJSON("palco-1", "Palco 1", precio: 3200, quedan: 0),
                ofertaJSON("pista", "Pista general", precio: 450, quedan: 300),
            ]
        }
        if conMapa {
            if comoTexto {
                let interno = (try? JSONSerialization.data(withJSONObject: snapshot())) ?? Data()
                ficha["seatMap"] = ["snapshotData": String(decoding: interno, as: UTF8.self)]
            } else {
                ficha["seatMap"] = ["id": "sm-1", "snapshotData": snapshot()]
            }
        } else {
            ficha["seatMap"] = NSNull()
        }
        return (try? JSONSerialization.data(withJSONObject: ficha)) ?? Data()
    }

    static func ofertaJSON(_ zona: String, _ nombre: String, precio: Double, quedan: Int) -> [String: Any] {
        [
            "id": "of-\(zona)", "name": nombre, "zone": zona, "basePrice": precio * 0.8, "allInPrice": precio,
            "remainingQuantity": quedan, "isAvailable": quedan > 0,
        ]
    }

    /// Una oferta que se une con la sección de su `zona` (el `slug` del mapa).
    static func oferta(
        _ zona: String, _ nombre: String, precio: Double, quedan: Int?, disponible: Bool = true
    ) -> Oferta {
        Oferta(
            id: "of-\(zona)", name: nombre, zone: zona, basePrice: precio * 0.8, allInPrice: precio,
            remainingQuantity: quedan, isAvailable: disponible, minAge: nil, buyerTypePrices: []
        )
    }
}
