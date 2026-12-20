import Foundation

// Lo que la puerta recuerda de esta sesión: los últimos 20 escaneos, las cifras del perfil, el estado de la lista
// sin señal y qué función va primero al elegir. Lógica pura: nada aquí toca la pantalla ni el reloj.

// MARK: Historial

/// Un renglón del historial de escaneos.
struct RegistroEscaneoPuerta: Identifiable, Equatable {
    let id: Int
    let ms: Int64
    let resultado: ResultadoPuerta
    /// Se validó en el teléfono con la lista descargada.
    let sinRed: Bool
    /// Sin señal, ¿se comprobó la firma del QR? Si no, un PASE sale ámbar y no verde.
    var firmaVerificada = false
    /// Cuándo se bajó la lista con la que se validó sin señal (ms desde 1970).
    var listaMs: Int64? = nil
    /// El modo (Entrada/Salida) con el que se escaneó; `nil` en un registro viejo. Cada fila del historial lo dice (PU4-03).
    var modo: ModoPuerta? = nil
    /// La entrada se deshizo (`undo-entry`): el renglón sigue en la lista, marcado, para que se vea qué pasó.
    var deshecha = false
    /// El boleto, para poder deshacer su entrada desde el historial (id del QR; `nil` si se escribió el código).
    var boletoId: String? = nil
    /// Un escaneo de demostración (solo en la versión de pruebas): su «deshacer» nunca llega al servidor.
    var esDemo = false

    /// «Entrada» o «Salida» de este renglón (de la acción si pasó; si no, del modo con que se escaneó).
    var etiquetaDeModo: String? {
        HistorialPuertaR8.etiquetaDeModo(resultado: resultado, modo: modo)
    }

    /// Lo que enseña el renglón: nombre o lugar, código con un solo formato y señal.
    var renglon: RenglonHistorial {
        let base = ReglasPuerta.renglonDeHistorial(resultado, sinRed: sinRed, firmaVerificada: firmaVerificada, listaMs: listaMs)
        if deshecha {
            return RenglonHistorial(titulo: "ENTRADA DESHECHA", principal: base.principal, apoyo: base.apoyo, tono: .ambar)
        }
        return base
    }

    /// ¿Esta fila se puede deshacer ahora? Una entrada o reingreso confirmado por el servidor, sin deshacer y dentro de
    /// los 10 minutos que deja el API. Lo validado sin señal todavía no llegó al servidor: no hay nada que deshacer.
    func sePuedeDeshacer(ahoraMs: Int64) -> Bool {
        guard !deshecha, !sinRed, case .pase(let accion, _) = resultado else { return false }
        return ReglasDeshacer.puede(accion: accion, marcadaMs: ms, ahoraMs: ahoraMs)
    }
}

/// Los últimos 20 escaneos, el más nuevo primero: sirve para revisar un veredicto que se pasó de largo.
struct HistorialPuerta: Equatable {
    static let maximo = 20

    private(set) var registros: [RegistroEscaneoPuerta] = []

    init() {}

    mutating func agregar(_ registro: RegistroEscaneoPuerta) {
        registros.insert(registro, at: 0)
        let sobran = registros.count - HistorialPuerta.maximo
        if sobran > 0 { registros.removeLast(sobran) }
    }

    var estaVacio: Bool { registros.isEmpty }

    /// Marca como deshecha la fila de un escaneo (su `id`).
    mutating func marcarDeshecha(id: Int) {
        guard let posicion = registros.firstIndex(where: { (r: RegistroEscaneoPuerta) -> Bool in r.id == id }) else { return }
        registros[posicion].deshecha = true
    }
}

// MARK: Cifras de la sesión

/// Escaneos, entradas, salidas y rechazos desde que se abrió la puerta. Un aviso (falla de señal, sin permiso) no
/// cuenta como escaneo: el boleto no se marcó.
struct ResumenSesionPuerta: Equatable {
    var escaneos = 0
    var entradas = 0
    var salidas = 0
    var rechazos = 0

    init() {}

    /// Las cifras que el teléfono guardó de esta función.
    init(_ guardadas: ContadoresPuerta) {
        escaneos = guardadas.escaneos
        entradas = guardadas.entradas
        salidas = guardadas.salidas
        rechazos = guardadas.rechazos
    }

    mutating func contar(_ resultado: ResultadoPuerta) {
        switch resultado {
        case .pase(let accion, _):
            if accion == .salida {
                salidas += 1
            } else {
                entradas += 1
            }
            escaneos += 1
        case .rechazo:
            rechazos += 1
            escaneos += 1
        case .aviso:
            break
        }
    }
}

// MARK: Lista sin señal

/// Cómo va la lista de boletos que se descarga para trabajar sin señal.
enum EstadoListaPuerta: Equatable {
    case sinDescargar
    case descargando(cargados: Int)
    case lista(MetaManifiesto)
    case falla(mensaje: String, meta: MetaManifiesto?)

    var tieneLista: Bool {
        if case .lista = self { return true }
        return false
    }

    /// Lo que se sabe de la lista guardada, si la hay.
    var meta: MetaManifiesto? {
        if case .lista(let m) = self { return m }
        return nil
    }

    /// El aviso discreto de por qué esta lista no trae claves de firma («Las claves se descargan el día del evento.»).
    /// `nil` si la lista trae claves, si ya hay otra cosa que decir o si el API no dio motivo.
    var avisoDeClaves: String? {
        PuertaSinRed.avisoDeClaves(meta?.sinClavesMotivo)
    }
}

/// Lo que dice la banda de arriba cuando hay algo que contar sobre la señal. Sin nada que decir no ocupa lugar.
enum BandaSinRedPuerta: Equatable {
    /// Sin señal y con lista: se valida en el teléfono.
    case validandoEnTelefono
    /// Sin señal y sin lista: no hay con qué validar.
    case sinListaSinSenal
    case descargando(cargados: Int)
    case sincronizando(pendientes: Int)
    case porSincronizar(pendientes: Int)
    case conflictos(cantidad: Int)

    /// El mismo orden de prioridad que Android: primero lo que impide trabajar, luego lo que se está haciendo.
    static func para(
        hayRed: Bool, lista: EstadoListaPuerta, sincronizando: Bool, pendientes: Int, conflictos: Int
    ) -> BandaSinRedPuerta? {
        if !hayRed { return lista.tieneLista ? .validandoEnTelefono : .sinListaSinSenal }
        if case .descargando(let cargados) = lista { return .descargando(cargados: cargados) }
        if sincronizando { return .sincronizando(pendientes: pendientes) }
        if pendientes > 0 { return .porSincronizar(pendientes: pendientes) }
        if conflictos > 0 { return .conflictos(cantidad: conflictos) }
        return nil
    }

    var texto: String {
        switch self {
        case .validandoEnTelefono:
            return "Sin señal · validando en el teléfono"
        case .sinListaSinSenal:
            return "Sin señal y sin lista descargada: no se puede validar"
        case .descargando(let cargados):
            return "Descargando la lista para trabajar sin señal… \(Formato.entero(cargados))"
        case .sincronizando(let pendientes):
            return "Sincronizando \(Formato.entero(pendientes)) escaneos…"
        case .porSincronizar(let pendientes):
            return "\(Formato.entero(pendientes)) escaneos sin señal por sincronizar"
        case .conflictos(let cantidad):
            let palabra = cantidad == 1 ? "boleto escaneado" : "boletos escaneados"
            return "\(cantidad) \(palabra) también en otra puerta"
        }
    }

    /// Texto del botón de la banda, si lleva uno: «Sincronizar» (hay cola) o «Entendido» (solo conflictos).
    var textoBoton: String? {
        switch self {
        case .porSincronizar: return "Sincronizar"
        case .conflictos: return "Entendido"
        default: return nil
        }
    }
}

// MARK: Elegir función

/// «En curso» si ya empezó hace menos de 6 h; «Hoy» si es del día de hoy en México; si no, próxima o pasada.
enum MomentoFuncionPuerta: Equatable {
    case enCurso
    case hoy
    case proxima
    case pasada

    /// Cuánto dura «en curso» una función después de su hora de inicio (un concierto o partido típico).
    static let horasEnCurso: Double = 6

    var etiqueta: String? {
        switch self {
        case .enCurso: return "En curso"
        case .hoy: return "Hoy"
        case .proxima, .pasada: return nil
        }
    }

    static func de(inicio: String?, ahora: Date = Date()) -> MomentoFuncionPuerta {
        guard let fecha = Formato.fecha(inicio) else { return .proxima }
        let transcurrido = ahora.timeIntervalSince(fecha)
        if transcurrido >= 0 && transcurrido <= horasEnCurso * 3600 { return .enCurso }
        if Formato.calendarioMx.isDate(fecha, inSameDayAs: ahora) { return .hoy }
        return fecha > ahora ? .proxima : .pasada
    }

    fileprivate var rango: Int {
        switch self {
        case .enCurso: return 0
        case .hoy: return 1
        case .proxima: return 2
        case .pasada: return 3
        }
    }

    /// En curso primero, luego hoy, luego las próximas por fecha y al final las pasadas.
    static func ordenar(_ funciones: [PuertaFuncion], ahora: Date = Date()) -> [PuertaFuncion] {
        let conIndice = Array(funciones.enumerated())
        let ordenadas = conIndice.sorted { (a: (offset: Int, element: PuertaFuncion), b: (offset: Int, element: PuertaFuncion)) -> Bool in
            let ra = MomentoFuncionPuerta.de(inicio: a.element.inicio, ahora: ahora).rango
            let rb = MomentoFuncionPuerta.de(inicio: b.element.inicio, ahora: ahora).rango
            if ra != rb { return ra < rb }
            let fa = a.element.fechaInicio
            let fb = b.element.fechaInicio
            if fa != fb { return fa < fb }
            return a.offset < b.offset
        }
        return ordenadas.map { (par: (offset: Int, element: PuertaFuncion)) -> PuertaFuncion in par.element }
    }
}
