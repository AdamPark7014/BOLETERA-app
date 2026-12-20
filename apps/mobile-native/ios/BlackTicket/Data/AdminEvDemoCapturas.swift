import Foundation

#if DEBUG
// Solo para las capturas del simulador (`BlackTicketUITests`): con el argumento de arranque `-BT_DEMO_IA 1`, «Armar borrador» NO
// llama a la IA real. Contesta tras unos segundos con un borrador de prueba que ya trae el origen de cada dato, para poder ver la
// pantalla «Revisa el borrador» y, desde ahí, crear un BORRADOR de prueba en la base desechable del runner. No existe en Release:
// en un teléfono de verdad el borrador siempre lo arma la IA.
enum AdminEvDemoParaCapturas {
    static let argumento: String = "BT_DEMO_IA"

    static var activo: Bool {
        UserDefaults.standard.bool(forKey: argumento)
    }

    /// El borrador de prueba, con el recinto que se pase (el primero de la lista) y una fecha unos meses adelante.
    static func borrador(recinto: AdminEvRecinto?, ahora: Date = Date()) -> AdminEvBorrador {
        let formato = DateFormatter()
        formato.locale = Locale(identifier: "en_US_POSIX")
        formato.timeZone = TimeZone(identifier: "America/Mexico_City")
        formato.dateFormat = "yyyy-MM-dd"
        let dia: String = formato.string(from: ahora.addingTimeInterval(75 * 86_400))
        let json: [String: Any] = [
            "title": "Noche de Prueba en vivo",
            "description": "Una noche de prueba con banda en vivo. Este evento lo creó la prueba de capturas: se puede borrar.",
            "summary": "Banda en vivo, una sola noche.",
            "category": "MUSIC",
            "genre": "Rock",
            "tags": ["en vivo", "prueba"],
            "artists": ["Banda de Prueba", "Invitado Especial"],
            "startDate": "\(dia)T20:00",
            "doorsAt": "\(dia)T19:00",
            "venueText": recinto?.nombre ?? "",
            "city": recinto?.ciudad ?? "",
            "venueId": recinto?.id ?? "",
            "zones": [
                ["name": "General", "price": 650, "capacity": 300],
                ["name": "VIP", "price": 1800, "capacity": 60],
            ],
            "minAge": 18,
            "evidence": [
                "title": ["from": "cartel", "quote": "NOCHE DE PRUEBA EN VIVO"],
                "artists": ["from": "cartel", "quote": "Banda de Prueba + Invitado Especial"],
                "date": ["from": "texto", "quote": "el sábado a las 8 pm"],
                "doors": ["from": "deducido", "quote": "una hora antes del inicio"],
                "venue": ["from": "texto", "quote": "en el recinto de siempre"],
                "zones": ["from": "texto", "quote": "general $650 y VIP $1,800"],
                "minAge": ["from": "falta", "quote": ""],
            ],
            "warnings": ["No dijiste cuántos lugares tiene cada zona: puse 300 y 60. Corrígelos si hace falta."],
            "source": "ia",
        ]
        guard let datos = try? JSONSerialization.data(withJSONObject: json),
              let borrador = AdminEvBorrador.desde(datos) else {
            return AdminEvBorrador.enBlanco(ahora: ahora)
        }
        return borrador
    }
}
#endif
