import Foundation
import MetricKit

/// Avisa al servidor que la app falló: `POST vigia/fallas`, pública y siempre 204. Gemelo de Android: `data/AvisoDeFallas.kt`.
///
/// Viaja solo la clase del error, el lugar, la pantalla y la versión. NUNCA el mensaje del error (puede traer un correo o un folio), la
/// sesión ni nada de la persona o su tarjeta. Sin señal, el aviso se pierde: avisar no frena ni truena la pantalla.
///
/// Los cierres inesperados los junta el sistema (MetricKit) y los entrega al abrir la app otra vez.
final class AvisoDeFallas: NSObject, MXMetricManagerSubscriber {
    static let compartido = AvisoDeFallas()

    /// `cierre`: la app se cerró sola · `gpu`: el 3D no pudo abrir.
    enum Tipo: String {
        case cierre, gpu
    }

    private static let maximoPorArranque = 5
    private static let claveDePantalla = "fallas.pantalla"

    private let candado = NSLock()
    private var enviadas = 0
    private var instalado = false
    private var actual = "/"
    /// La pantalla en la que se quedó la app la vez pasada: el sistema no la dice al entregar un cierre.
    private var pantallaAnterior = "/"

    private lazy var red: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 12
        c.httpCookieStorage = nil
        return URLSession(configuration: c)
    }()

    /// Una vez por arranque, antes de abrir la primera pantalla.
    func instalar() {
        candado.lock()
        let yaEstaba: Bool = instalado
        if !yaEstaba {
            instalado = true
            pantallaAnterior = UserDefaults.standard.string(forKey: Self.claveDePantalla) ?? "/"
        }
        candado.unlock()
        if !yaEstaba { MXMetricManager.shared.add(self) }
    }

    /// La pantalla abierta, por su nombre fijo («/admin/eventos»): sin ids ni folios.
    func enPantalla(_ ruta: String) {
        candado.lock()
        let cambio: Bool = actual != ruta
        actual = ruta
        candado.unlock()
        if cambio { UserDefaults.standard.set(ruta, forKey: Self.claveDePantalla) }
    }

    /// Una falla que la app sí atrapó. `codigo` es un código propio («sin-webgl»), nunca un mensaje.
    func avisar(_ tipo: Tipo, codigo: String, archivo: String) {
        candado.lock()
        let ruta: String = actual
        candado.unlock()
        enviar(Self.cuerpo(tipo, nombre: Self.nombre(de: codigo), archivo: archivo, ruta: ruta, version: Self.version))
    }

    // MARK: Cierres (los entrega el sistema)

    func didReceive(_ payloads: [MXMetricPayload]) {}

    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        candado.lock()
        let ruta: String = pantallaAnterior
        candado.unlock()
        let binario: String = Bundle.main.executableURL?.lastPathComponent ?? "BlackTicket"
        for cierre in payloads.flatMap({ (p: MXDiagnosticPayload) -> [MXCrashDiagnostic] in p.crashDiagnostics ?? [] }) {
            enviar(Self.cuerpo(
                .cierre,
                nombre: Self.nombreDeSenal(cierre.signal?.intValue),
                archivo: Self.lugar(enArbol: cierre.callStackTree.jsonRepresentation(), binario: binario),
                ruta: ruta,
                version: "\(cierre.applicationVersion)+\(cierre.metaData.applicationBuildVersion)"
            ))
        }
    }

    // MARK: Lo que viaja (sin red, para probarlo)

    static func cuerpo(_ tipo: Tipo, nombre: String, archivo: String?, ruta: String, version: String) -> [String: String] {
        var o: [String: String] = ["origen": "app-ios", "tipo": tipo.rawValue, "nombre": nombre, "ruta": ruta, "version": version]
        if let archivo { o["archivo"] = archivo }
        return o
    }

    /// El servidor solo acepta letras, números, punto, «_» y «$».
    static func nombre(de codigo: String) -> String {
        String(codigo.map { (c: Character) -> Character in
            c.isASCII && (c.isLetter || c.isNumber || c == "." || c == "_") ? c : "_"
        })
    }

    static func nombreDeSenal(_ senal: Int?) -> String {
        guard let senal else { return "Cierre" }
        let conocidas: [Int32: String] = [
            SIGABRT: "SIGABRT", SIGSEGV: "SIGSEGV", SIGBUS: "SIGBUS", SIGILL: "SIGILL", SIGTRAP: "SIGTRAP", SIGFPE: "SIGFPE", SIGKILL: "SIGKILL",
        ]
        return conocidas[Int32(truncatingIfNeeded: senal)] ?? "Senal_\(senal)"
    }

    /// Dónde tronó, dentro del binario de la app («BlackTicket+1a2b3c»): el sistema no da archivo ni línea, y con ese número y los
    /// símbolos de la versión se saca el renglón. Sin un tramo de la app, solo el nombre del binario.
    static func lugar(enArbol datos: Data, binario: String) -> String {
        guard let raiz = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let pilas = raiz["callStacks"] as? [[String: Any]] else { return binario }
        let culpable: [String: Any]? = pilas.first { (p: [String: Any]) -> Bool in p["threadAttributed"] as? Bool == true } ?? pilas.first
        var tramos: [[String: Any]] = culpable?["callStackRootFrames"] as? [[String: Any]] ?? []
        var pasos = 0
        while let tramo = tramos.first, pasos < 200 {
            if tramo["binaryName"] as? String == binario, let lugar = (tramo["offsetIntoBinaryTextSegment"] as? NSNumber)?.uint64Value {
                return binario + "+" + String(lugar, radix: 16)
            }
            tramos = tramo["subFrames"] as? [[String: Any]] ?? []
            pasos += 1
        }
        return binario
    }

    private static var version: String {
        let build: String = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0"
        return "\(VersionDeApp.versionActual)+\(build)"
    }

    private func enviar(_ cuerpo: [String: String]) {
        candado.lock()
        enviadas += 1
        let cabe: Bool = enviadas <= Self.maximoPorArranque
        candado.unlock()
        guard cabe, let json = try? JSONSerialization.data(withJSONObject: cuerpo) else { return }
        var pedido = URLRequest(url: Configuracion.apiBase.appendingPathComponent("vigia/fallas"))
        pedido.httpMethod = "POST"
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.httpBody = json
        red.dataTask(with: pedido).resume()
    }
}
