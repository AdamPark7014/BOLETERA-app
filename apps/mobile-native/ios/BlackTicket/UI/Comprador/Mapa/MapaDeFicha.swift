import SwiftUI

/// El mapa del recinto ya conectado al modelo de la ficha: lo que se elige en él se ve elegido en la lista y al revés.
/// `alto` fija el alto (una columna, dentro del scroll); sin él, el mapa llena el espacio que le den (dos paneles).
@MainActor
struct MapaDeFicha: View {
    @Environment(SessionStore.self) private var sesion
    let modelo: EventoModelo
    var alto: CGFloat? = nil

    var body: some View {
        MapaSeccion(
            ui: modelo.mapaUi,
            zonas: modelo.zonasMapa,
            pintura: modelo.pintura,
            ofertaElegidaId: modelo.ofertaId,
            asientosElegidos: modelo.asientosElegidos,
            enfoque: modelo.enfoque,
            maxAsientos: modelo.maximoAsientos,
            alto: alto,
            alElegirZona: { (zona: ZonaMapa) in modelo.elegirDelMapa(zona) },
            alElegirAsientos: { (lista: [AsientoElegido], zona: ZonaMapa) in
                modelo.elegirAsientos(lista, zona: zona)
            },
            alNecesitarAsientos: { modelo.cargarAsientos(api: sesion.comprador) },
            alReintentarAsientos: { modelo.cargarAsientos(api: sesion.comprador, forzar: true) }
        )
    }
}
