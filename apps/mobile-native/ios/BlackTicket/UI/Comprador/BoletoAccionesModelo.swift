import Observation
import SwiftUI

/// Un archivo temporal listo para compartir (el PDF de los boletos).
struct BoletoArchivo: Identifiable {
    let id = UUID()
    let url: URL
}

/// Lo que dejó el intento de preparar el PDF.
enum BoletoPdfResultado {
    case listo(BoletoArchivo)
    case fallo(String)
}

/// Lo que hacen las acciones de la pantalla de un boleto fuera de la cartera: transferencias en espera
/// y el PDF de la orden.
@MainActor
@Observable
final class BoletoAccionesModelo {
    /// Transferencias que la persona ofreció y la otra aún no acepta.
    private(set) var pendientes: [TransferenciaPendiente] = []
    private(set) var preparandoPdf = false
    private(set) var cancelando = false

    /// `GET tickets/transfer/mine`. Si falla, se queda lo que había: el aviso es un extra, no bloquea nada.
    func cargarPendientes(comprador: ApiComprador) async {
        guard let datos = try? await comprador.api.get("tickets/transfer/mine") else { return }
        pendientes = TransferenciasParser.pendientes(datos)
    }

    /// `POST tickets/transfer/:id/cancel`. Devuelve el mensaje del error, o `nil` si salió bien.
    func cancelarTransferencia(comprador: ApiComprador, id: String) async -> String? {
        guard !cancelando else { return nil }
        cancelando = true
        defer { cancelando = false }
        do {
            let ruta = "tickets/transfer/\(ApiComprador.segmento(id))/cancel"
            _ = try await comprador.api.post(ruta, json: [:])
            pendientes.removeAll { $0.id == id }
            return nil
        } catch {
            if esCancelacion(error) { return nil }
            return mensajeDe(error)
        }
    }

    /// Baja el PDF de la orden y lo guarda como `boletos-<folio>.pdf` en la carpeta temporal.
    /// Antes borra los PDF que dejó una descarga anterior.
    func prepararPdf(comprador: ApiComprador, folio: String) async -> BoletoPdfResultado? {
        guard !preparandoPdf else { return nil }
        preparandoPdf = true
        defer { preparandoPdf = false }
        do {
            let datos: Data = try await comprador.pdfDeBoletos(publicId: folio)
            guard !datos.isEmpty else {
                return .fallo("El PDF llegó vacío. Inténtalo de nuevo.")
            }
            let gestor = FileManager.default
            let carpeta: URL = gestor.temporaryDirectory
            if let archivos = try? gestor.contentsOfDirectory(at: carpeta, includingPropertiesForKeys: nil) {
                for archivo in archivos where archivo.lastPathComponent.hasPrefix("boletos-") && archivo.pathExtension == "pdf" {
                    try? gestor.removeItem(at: archivo)
                }
            }
            let destino: URL = carpeta.appendingPathComponent(CompradorBoletosLogica.nombrePdf(folio: folio))
            try datos.write(to: destino, options: [.atomic, .completeFileProtection])
            return .listo(BoletoArchivo(url: destino))
        } catch {
            if esCancelacion(error) { return nil }
            if error is ApiError { return .fallo(mensajeDe(error)) }
            return .fallo("No se pudo guardar el PDF en este \(TextosSalida.aparatoActual()).")
        }
    }
}
