import SwiftUI

/// El mapa del recinto ya conectado al modelo de la ficha: lo que se elige en él se ve elegido en la lista y al revés.
/// `alto` fija el alto (una columna, dentro del scroll); sin él, el mapa llena el espacio que le den (dos paneles).
@MainActor
struct MapaDeFicha: View {
    @Environment(SessionStore.self) private var sesion
    let modelo: EventoModelo
    var alto: CGFloat? = nil
    /// Abre la lista de espera de una zona agotada («Avisarme si se libera» de la tarjeta de la zona). `nil`: no se ofrece.
    var pedirEspera: ((Oferta?) -> Void)? = nil

    /// Identificador de la hoja de la zona dentro del scroll de la ficha: se usa para traerla a la vista al tocar una zona.
    static let idDeLaHoja: String = "mapa-hoja-de-zona"
    /// Identificador del mapa entero (plano, controles, leyenda y tarjeta): la ficha lo pega arriba al tocar una zona.
    static let idDelMapa: String = "mapa-del-recinto"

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
            alReintentarAsientos: { modelo.cargarAsientos(api: sesion.comprador, forzar: true) },
            alAbrirHoja: { modelo.hojaAbierta() },
            alTocarAgotada: { (zona: ZonaMapa) in modelo.soltarPorAgotada(zona) },
            alAvisarme: pedirEspera == nil ? nil : { (oferta: Oferta) in pedirEspera?(oferta) }
        )
        .id(Self.idDelMapa)
    }
}
