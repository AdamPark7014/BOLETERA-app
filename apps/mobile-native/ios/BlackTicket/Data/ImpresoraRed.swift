import Foundation
import Network

/// Cómo acabó de verdad: decide si el siguiente intento es el mismo papel o una reimpresión.
enum ResultadoDeImpresion: Equatable {
    /// Salió. El texto avisa algo que revisar (se acabó el papel).
    case impresa(String?)
    /// No se mandó ni un byte del boleto: se puede reintentar sin miedo a sacar dos.
    case fallo(String)
    /// Se cortó a medias: pudo salir papel.
    case incierta(String)

    var estado: String {
        switch self {
        case .impresa: return "IMPRESA"
        case .fallo: return "FALLO"
        case .incierta: return "INCIERTA"
        }
    }

    var detalle: String? {
        switch self {
        case .impresa(let texto): return texto
        case .fallo(let texto), .incierta(let texto): return texto
        }
    }
}

/// Lleva los bytes a la impresora por TCP (puerto 9100). Todo tiene tope: sin papel la impresora deja de leer y el envío se
/// quedaría esperando para siempre.
struct ImpresoraRed {
    var conectar: TimeInterval = 5
    /// La primera vez iOS pregunta si la app puede usar la red local: da tiempo a leer y aceptar.
    var permiso: TimeInterval = 20
    var estado: TimeInterval = 1
    var base: TimeInterval = 20
    var porBoleto: TimeInterval = 4

    static let sinImpresora =
        "La impresora no contesta. Revisa que esté encendida y que el teléfono use el mismo Wi-Fi."
    static let sinPermiso =
        "Falta el permiso de red local. Actívalo en Ajustes, Privacidad y seguridad, Red local, y vuelve a intentar."
    static let sinPapel = "La impresora no tiene papel. Ponle un rollo y vuelve a intentar."
    static let tapaAbierta = "La tapa de la impresora está abierta. Ciérrala y vuelve a intentar."
    static let seCorto = "Se cortó la conexión a medias. Revisa qué boletos salieron."
    static let dejoDeContestar = "La impresora dejó de contestar. Revisa el papel y qué boletos salieron."
    static let seAcaboElPapel = "Se acabó el papel. Revisa el último boleto."

    func mandar(host: String, puerto: Int, datos: Data, consultaEstado: Bool, boletos: Int) async -> ResultadoDeImpresion {
        guard let conexion = ConexionDeImpresora(host: host, puerto: puerto) else { return .fallo(Self.sinImpresora) }
        defer { conexion.cerrar() }

        switch await conexion.abrir(plazo: conectar, permiso: permiso) {
        case .abierta: break
        case .sinPermiso: return .fallo(Self.sinPermiso)
        case .noContesta: return .fallo(Self.sinImpresora)
        }

        var contesta = false
        if consultaEstado {
            // DLE EOT n (ESC/POS): 4 = papel, 2 = por qué está fuera de línea. Sus respuestas siempre llevan los bits 1 y 4.
            let papel: UInt8? = await preguntar(conexion, 4)
            contesta = papel != nil
            if let papel, papel & 0x60 == 0x60 { return .fallo(Self.sinPapel) }
            // Si no contestó la primera, tampoco la segunda: no se espera otra vez.
            if contesta, let tapa = await preguntar(conexion, 2), tapa & 0x04 != 0 { return .fallo(Self.tapaAbierta) }
            if conexion.seCerro { return .fallo(Self.sinImpresora) }
        }

        // Desde aquí, cualquier corte pudo dejar papel afuera.
        let tope: TimeInterval = base + porBoleto * Double(boletos)
        guard await conexion.enviar(datos, ultimo: !contesta, plazo: tope) else { return .incierta(Self.seCorto) }
        if !contesta {
            // Cerrar con respuestas sin leer corta la conexión en seco y la impresora puede perder el final del boleto.
            _ = await conexion.leer(plazo: 2) { (_: UInt8) -> Bool in false }
            return .impresa(nil)
        }
        // GS r 1, que el servidor pone al final: contesta cuando ya imprimió todo, con los bits 4 y 7 en cero.
        guard let fin = await conexion.leer(plazo: tope, { (b: UInt8) -> Bool in b & 0x90 == 0 }) else {
            return .incierta(Self.dejoDeContestar)
        }
        return .impresa(fin & 0x0C != 0 ? Self.seAcaboElPapel : nil)
    }

    private func preguntar(_ conexion: ConexionDeImpresora, _ n: UInt8) async -> UInt8? {
        guard await conexion.enviar(Data([0x10, 0x04, n]), ultimo: false, plazo: estado) else { return nil }
        return await conexion.leer(plazo: estado) { (b: UInt8) -> Bool in b & 0x93 == 0x12 }
    }
}

/// `NWConnection` con `async` y un tope en cada paso. Todo su estado vive en `cola`.
private final class ConexionDeImpresora: @unchecked Sendable {
    enum Apertura { case abierta, sinPermiso, noContesta }

    private let conexion: NWConnection
    private let cola = DispatchQueue(label: "mx.boletera.impresora")
    private var llegados: [UInt8] = []
    private var cerrada = false
    private var alLlegar: (() -> Void)?
    private var alCambiar: ((NWConnection.State) -> Void)?

    init?(host: String, puerto: Int) {
        guard let numero = UInt16(exactly: puerto), let destino = NWEndpoint.Port(rawValue: numero) else { return nil }
        let parametros: NWParameters = .tcp
        // Por el Wi-Fi aunque no tenga internet: nunca por los datos móviles.
        parametros.prohibitedInterfaceTypes = [.cellular]
        conexion = NWConnection(host: NWEndpoint.Host(host), port: destino, using: parametros)
    }

    var seCerro: Bool { return cola.sync { cerrada } }

    func abrir(plazo: TimeInterval, permiso: TimeInterval) async -> Apertura {
        conexion.stateUpdateHandler = { [weak self] (nuevo: NWConnection.State) in self?.alCambiar?(nuevo) }
        let primera: Apertura = await esperar(plazo, alVencer: .noContesta) { (fin: @escaping (Apertura) -> Void) in
            self.vigilar(fin)
            self.conexion.start(queue: self.cola)
        }
        if primera != .noContesta || !faltaPermiso { return primera }
        // La alerta de iOS sigue en pantalla; al aceptar, la conexión se reintenta sola.
        return await esperar(permiso, alVencer: .sinPermiso) { (fin: @escaping (Apertura) -> Void) in
            self.vigilar(fin)
            self.alCambiar?(self.conexion.state)
        }
    }

    private var faltaPermiso: Bool { return conexion.currentPath?.unsatisfiedReason == .localNetworkDenied }

    private func vigilar(_ fin: @escaping (Apertura) -> Void) {
        alCambiar = { [weak self] (nuevo: NWConnection.State) in
            guard let self else { return }
            switch nuevo {
            case .ready:
                self.alCambiar = nil
                self.recibir()
                fin(.abierta)
            case .failed, .cancelled:
                fin(.noContesta)
            case .waiting(let error):
                // Apagada o sin ese puerto: esperar más no la prende.
                if case .posix(.ECONNREFUSED) = error { fin(.noContesta) }
            default:
                break
            }
        }
    }

    /// `ultimo`: ya no se manda nada más y la impresora lo sabe.
    func enviar(_ datos: Data, ultimo: Bool, plazo: TimeInterval) async -> Bool {
        return await esperar(plazo, alVencer: false) { (fin: @escaping (Bool) -> Void) in
            self.conexion.send(
                content: datos,
                contentContext: ultimo ? .finalMessage : .defaultMessage,
                // Un envío sin completar detiene al siguiente que cambie de contexto: el boleto nunca saldría.
                isComplete: true,
                completion: .contentProcessed { (error: NWError?) in fin(error == nil) }
            )
        }
    }

    /// El primer byte que sirve, o `nil` si no llega a tiempo o la impresora cierra.
    func leer(plazo: TimeInterval, _ sirve: @escaping (UInt8) -> Bool) async -> UInt8? {
        let byte: UInt8? = await esperar(plazo, alVencer: nil) { (fin: @escaping (UInt8?) -> Void) in
            self.alLlegar = { [weak self] in
                guard let self else { return }
                while !self.llegados.isEmpty {
                    let b: UInt8 = self.llegados.removeFirst()
                    if sirve(b) {
                        self.alLlegar = nil
                        fin(b)
                        return
                    }
                }
                if self.cerrada { fin(nil) }
            }
            self.alLlegar?()
        }
        return byte
    }

    func cerrar() {
        cola.async {
            self.alLlegar = nil
            self.alCambiar = nil
            self.conexion.cancel()
        }
    }

    private func recibir() {
        conexion.receive(minimumIncompleteLength: 1, maximumLength: 256) { [weak self] (datos, _, completo, error) in
            guard let self else { return }
            if let datos { self.llegados.append(contentsOf: datos) }
            self.cerrada = completo || error != nil
            self.alLlegar?()
            if !self.cerrada { self.recibir() }
        }
    }

    /// Corre `iniciar` en la cola y da lo primero que llegue: su respuesta o `alVencer`.
    private func esperar<T>(
        _ plazo: TimeInterval, alVencer: T, _ iniciar: @escaping (@escaping (T) -> Void) -> Void
    ) async -> T {
        return await withCheckedContinuation { (continuacion: CheckedContinuation<T, Never>) in
            let unica = Unica(continuacion)
            cola.async {
                self.cola.asyncAfter(deadline: .now() + plazo) { unica.dar(alVencer) }
                iniciar { (valor: T) in unica.dar(valor) }
            }
        }
    }

    /// Una continuación solo se puede contestar una vez. Se usa siempre desde `cola`.
    private final class Unica<T>: @unchecked Sendable {
        private var continuacion: CheckedContinuation<T, Never>?

        init(_ continuacion: CheckedContinuation<T, Never>) { self.continuacion = continuacion }

        func dar(_ valor: T) {
            continuacion?.resume(returning: valor)
            continuacion = nil
        }
    }
}
