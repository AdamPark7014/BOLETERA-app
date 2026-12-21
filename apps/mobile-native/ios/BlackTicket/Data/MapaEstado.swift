import Foundation

// Estado del mapa en la ficha del evento. Port de Android: `ui/mapa/MapaUi.kt`.

/// Qué se ve en el lugar del mapa.
enum FaseMapa {
    /// Se está leyendo el mapa: esqueleto con la silueta del recinto.
    case cargando
    case listo
    /// El evento no trae mapa: se dice y la lista de zonas sigue sirviendo.
    case sinMapa
}

/// Estado de los asientos individuales (solo se piden al acercar el mapa).
enum FaseAsientos { case ninguna, cargando, lista, sinSenal }

/// Los estados de los asientos ya acomodados por sección y posición: dibujar no busca ids en un diccionario.
/// Se arma una vez cuando llegan las páginas del API (fuera del hilo principal) y no cambia después.
final class EstadosAsientos: @unchecked Sendable {
    /// Por id de asiento, tal como lo mandó el API.
    let porId: [String: EstadoAsiento]
    /// Por sección (mismo orden que `mapa.secciones`) y asiento: 1 libre, 2 apartado, 3 ocupado.
    /// Lo que el API no menciona se toma por ocupado, igual que en Android.
    let porSeccion: [[UInt8]]
    /// Los asientos accesibles (ids), tal como los marca el servidor.
    let accesibles: Set<String>

    init(mapa: MapaRecinto, porId: [String: EstadoAsiento], accesibles: Set<String> = []) {
        self.porId = porId
        self.accesibles = accesibles
        var secciones: [[UInt8]] = []
        secciones.reserveCapacity(mapa.secciones.count)
        for s in mapa.secciones {
            guard let a = s.asientos else {
                secciones.append([])
                continue
            }
            var codigos = [UInt8](repeating: 3, count: a.cantidad)
            for k in 0..<a.cantidad {
                switch porId[a.ids[k]] {
                case .some(.disponible): codigos[k] = 1
                case .some(.apartado): codigos[k] = 2
                default: codigos[k] = 3
                }
            }
            secciones.append(codigos)
        }
        self.porSeccion = secciones
    }

    func estado(seccion: Int, indice: Int) -> EstadoAsiento {
        guard seccion < porSeccion.count, indice < porSeccion[seccion].count else { return .vendido }
        switch porSeccion[seccion][indice] {
        case 1: return .disponible
        case 2: return .apartado
        default: return .vendido
        }
    }
}

/// Todo lo que el mapa necesita de la pantalla: el mapa leído y el estado de cada asiento cuando ya se pidió.
/// `estados` va vacío hasta que el comprador acerca el mapa: no se piden 17,600 asientos por abrir una ficha.
struct MapaUi {
    var eventId: String = ""
    var fase: FaseMapa = .cargando
    var mapa: MapaRecinto? = nil
    var faseAsientos: FaseAsientos = .ninguna
    var estados: EstadosAsientos? = nil

    static let sinMapa = MapaUi(fase: .sinMapa)
}

/// «Centra esta zona»: se manda al mapa cuando la zona se elige desde la lista. `n` cambia en cada pedido.
struct EnfoqueMapa: Equatable {
    let ofertaId: String
    let n: Int
    /// `true`: «Elegir asientos» de la lista; el mapa se acerca hasta los asientos de la zona (no solo la centra).
    var asientos: Bool = false
}
