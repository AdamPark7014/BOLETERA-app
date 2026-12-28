import Foundation
import Observation

/// En qué va la impresión que se pidió.
enum PasoDeImpresion: Equatable {
    case nada
    case imprimiendo
    case salio(aviso: String?)
    /// No salió nada: se puede reintentar sin sacar dos papeles.
    case noSalio(String)
    /// Pudo salir algo: el cajero mira el papel antes de volver a imprimir.
    case duda(String)
}

/// Imprimir en la impresora del Wi-Fi y administrar las impresoras.
@MainActor
@Observable
final class ImpresionModelo {
    /// La última impresora que usó este teléfono: cada caja tiene la suya al lado.
    static let claveRecordada = "taquilla.impresora"

    private(set) var impresoras: [Impresora] = []
    private(set) var cargando = true
    private(set) var falloDeCarga: String?
    /// El servidor instalado todavía no sabe imprimir: solo se avisa, sin «Reintentar» ni «Agregar impresora».
    private(set) var faltaEnServidor = false
    private(set) var tipos: [TipoDeImpresora] = []
    private(set) var elegidaId: String?
    private(set) var paso: PasoDeImpresion = .nada
    /// Cuántas veces salió ya el papel de esta venta: con una o más, el siguiente dice REIMPRESIÓN.
    private(set) var veces = 0
    private(set) var guardando = false
    private(set) var errorAlGuardar: String?

    @ObservationIgnored private let servidor: ServidorDeImpresion?
    @ObservationIgnored private let red: ImpresoraRed
    @ObservationIgnored private let memoria: UserDefaults
    /// La llave de cada papel que todavía no sale; con la misma, el servidor no lo cuenta dos veces.
    @ObservationIgnored private var llaves: [String: String] = [:]

    init(servidor: ServidorDeImpresion?, red: ImpresoraRed = ImpresoraRed(), memoria: UserDefaults = .standard) {
        self.servidor = servidor
        self.red = red
        self.memoria = memoria
        self.elegidaId = memoria.string(forKey: Self.claveRecordada)
    }

    var disponibles: [Impresora] { return impresoras.filter { (i: Impresora) -> Bool in i.activa } }
    var elegida: Impresora? {
        return disponibles.first { (i: Impresora) -> Bool in i.id == elegidaId } ?? disponibles.first
    }
    var imprimiendo: Bool { return paso == .imprimiendo }

    func cargar(orderId: String? = nil) async {
        guard let servidor else {
            cargando = false
            falloDeCarga = "No hay una sesión de taquilla abierta."
            return
        }
        cargando = impresoras.isEmpty
        falloDeCarga = nil
        faltaEnServidor = false
        do {
            impresoras = try await servidor.impresoras()
        } catch {
            falloDeCarga = TaquillaErrores.aviso(error, porOmision: "No pudimos cargar las impresoras.")
            if let api = error as? ApiError, api.codigo == 404 { faltaEnServidor = ApiError.esRutaQueFalta(api.mensajeServidor) }
        }
        cargando = false
        // Solo cambia el texto del botón; el papel lo marca el servidor aunque esto falle.
        if let orderId, let n = try? await servidor.vecesImpresa(orderId: orderId) { veces = max(veces, n) }
    }

    func cargarTipos() async {
        guard let servidor, tipos.isEmpty else { return }
        do {
            tipos = try await servidor.tiposDeImpresora()
        } catch {
            errorAlGuardar = TaquillaErrores.aviso(error, porOmision: "No pudimos cargar los tipos de impresora.")
        }
    }

    func elegir(_ id: String) {
        if imprimiendo { return }
        recordar(id)
        paso = .nada
    }

    func imprimir(orderId: String) async {
        if let elegida { await mandar(.boletos, en: elegida, orderId: orderId) }
    }

    func probar(_ impresora: Impresora) async {
        await mandar(.prueba, en: impresora, orderId: nil)
    }

    private func mandar(_ tipo: TipoDeImpresion, en impresora: Impresora, orderId: String?) async {
        guard let servidor, !imprimiendo else { return }
        paso = .imprimiendo
        let clave = "\(orderId ?? "")|\(impresora.id)"
        let llave: String = llaves[clave] ?? UUID().uuidString
        llaves[clave] = llave

        let trabajo: TrabajoDeImpresion
        do {
            trabajo = try await servidor.prepararImpresion(
                llave: llave, tipo: tipo, impresoraId: impresora.id, orderId: orderId
            )
        } catch {
            paso = .noSalio(TaquillaErrores.aviso(error, porOmision: "No pudimos preparar la impresión."))
            return
        }
        guard let datos = trabajo.datos, let destino = trabajo.impresora else {
            llaves[clave] = nil
            paso = trabajo.estado == "IMPRESA"
                ? .salio(aviso: nil)
                : .duda("Este papel pudo haber salido antes. Revisa la impresora.")
            return
        }
        let resultado: ResultadoDeImpresion = await red.mandar(
            host: destino.host, puerto: destino.puerto, datos: datos,
            consultaEstado: trabajo.consultaEstado, boletos: trabajo.boletos
        )
        if case .fallo(let mensaje) = resultado {
            // Primero lo sabe el servidor: si el reintento le ganara a este aviso, el papel bueno quedaría como fallido.
            try? await servidor.avisarImpresion(trabajo, resultado: resultado)
            paso = .noSalio(mensaje)
            return
        }
        llaves[clave] = nil
        if orderId != nil { veces += 1 }
        if case .incierta(let mensaje) = resultado {
            paso = .duda(mensaje)
        } else {
            paso = .salio(aviso: resultado.detalle)
        }
        // Aparte: sigue aunque se cierre la hoja. Si nunca llega, el servidor ya cuenta el papel como posible.
        Task {
            for espera in [UInt64(2), 6, 0] {
                do {
                    try await servidor.avisarImpresion(trabajo, resultado: resultado)
                    return
                } catch {
                    try? await Task.sleep(nanoseconds: espera * 1_000_000_000)
                }
            }
        }
    }

    // MARK: Administrar

    /// `true` si se guardó.
    func guardar(id: String?, nombre: String, host: String, puerto: Int, perfil: String) async -> Bool {
        return await cambiar("No pudimos guardar la impresora.") { (servidor: ServidorDeImpresion) in
            let guardada: Impresora = try await servidor.guardarImpresora(
                id: id, nombre: nombre.trimmingCharacters(in: .whitespacesAndNewlines), host: host, puerto: puerto, perfil: perfil
            )
            // Se acaba de instalar junto a este teléfono: es la que va a usar.
            if id == nil { self.recordar(guardada.id) }
        }
    }

    func hacerPredeterminada(_ id: String) async {
        _ = await cambiar("No pudimos cambiar la predeterminada.") { (servidor: ServidorDeImpresion) in
            try await servidor.hacerPredeterminada(impresoraId: id)
        }
    }

    func quitar(_ id: String) async -> Bool {
        return await cambiar("No pudimos quitar la impresora.") { (servidor: ServidorDeImpresion) in
            try await servidor.quitarImpresora(id: id)
        }
    }

    func olvidarAvisos() {
        errorAlGuardar = nil
        if !imprimiendo { paso = .nada }
    }

    private func recordar(_ id: String) {
        elegidaId = id
        memoria.set(id, forKey: Self.claveRecordada)
    }

    private func cambiar(
        _ porOmision: String, _ accion: @MainActor (ServidorDeImpresion) async throws -> Void
    ) async -> Bool {
        guard let servidor, !guardando else { return false }
        guardando = true
        errorAlGuardar = nil
        defer { guardando = false }
        do {
            try await accion(servidor)
            await cargar()
            return true
        } catch {
            errorAlGuardar = TaquillaErrores.aviso(error, porOmision: porOmision)
            return false
        }
    }
}
