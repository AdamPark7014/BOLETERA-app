import Foundation
import PDFKit
import UIKit

// Del archivo que elige la persona (foto, escaneo o PDF) al texto `data:…;base64,…` que acepta `from-plan`.
// El API rechaza lo que pase de 7,000,000 de caracteres (unos 5 MB): una foto de 12 megapíxeles pesa más, así que se reduce
// (lado largo de 2,200 px a JPEG) y, si todavía no cabe, se reduce más. Un PDF liviano se manda tal cual; uno pesado se vuelve
// la imagen de su primera página.

enum ErrorPlano: LocalizedError {
    case noSePudoLeer
    case muyPesado

    var errorDescription: String? {
        switch self {
        case .noSePudoLeer: return "No pudimos abrir ese archivo. Usa una foto, un escaneo o un PDF del plano."
        case .muyPesado: return "El plano pesa demasiado aun reducido. Toma la foto otra vez, más de cerca y sin tanto fondo."
        }
    }
}

/// Un plano ya preparado: el texto para el API, una imagen para enseñarlo y un nombre corto.
struct PlanoListo: @unchecked Sendable {
    var archivo: String
    var vista: UIImage
    var nombre: String
    var esPDF: Bool
    /// Tamaño del archivo que se va a mandar, en MB con un decimal («3.2»).
    var megas: String
}

enum PreparadorPlano {
    static let lados: [CGFloat] = [2200, 1800, 1400, 1100, 800]
    static let calidades: [CGFloat] = [0.8, 0.65, 0.5]

    /// Cuántos caracteres base64 salen de `bytes` bytes.
    static func largoBase64(_ bytes: Int) -> Int { (bytes + 2) / 3 * 4 }

    /// Baja la imagen al lado largo pedido, sobre fondo blanco (un PDF o un PNG con transparencia no deben quedar negros).
    static func reducir(_ imagen: UIImage, ladoMax: CGFloat) -> UIImage {
        let pxAncho = imagen.size.width * imagen.scale
        let pxAlto = imagen.size.height * imagen.scale
        let mayor = max(pxAncho, pxAlto)
        if mayor <= 0 { return imagen }
        let factor = min(1, ladoMax / mayor)
        let destino = CGSize(width: max(1, (pxAncho * factor).rounded()), height: max(1, (pxAlto * factor).rounded()))
        let formato = UIGraphicsImageRendererFormat.default()
        formato.scale = 1
        formato.opaque = true
        return UIGraphicsImageRenderer(size: destino, format: formato).image { (contexto: UIGraphicsImageRendererContext) in
            UIColor.white.setFill()
            contexto.fill(CGRect(origin: .zero, size: destino))
            imagen.draw(in: CGRect(origin: .zero, size: destino))
        }
    }

    /// `data:image/jpeg;base64,…` que cabe en el límite, o `nil` si ni a 800 px y calidad media cabe.
    static func jpeg(_ imagen: UIImage) -> (texto: String, bytes: Int)? {
        for lado in lados {
            let reducida = reducir(imagen, ladoMax: lado)
            for calidad in calidades {
                guard let datos = reducida.jpegData(compressionQuality: calidad) else { continue }
                if largoBase64(datos.count) <= LimitesRecinto.maxBase64 {
                    return ("data:image/jpeg;base64," + datos.base64EncodedString(), datos.count)
                }
            }
        }
        return nil
    }

    static func desdeImagen(_ imagen: UIImage, nombre: String) throws -> PlanoListo {
        guard let r = jpeg(imagen) else { throw ErrorPlano.muyPesado }
        return PlanoListo(archivo: r.texto, vista: imagen, nombre: nombre, esPDF: false, megas: megas(r.bytes))
    }

    static func desdePDF(_ datos: Data, nombre: String) throws -> PlanoListo {
        guard let pdf = PDFDocument(data: datos), let pagina = pdf.page(at: 0) else { throw ErrorPlano.noSePudoLeer }
        let caja = pagina.bounds(for: .mediaBox)
        let mayor = max(caja.width, caja.height)
        if mayor <= 0 { throw ErrorPlano.noSePudoLeer }
        let escala = 1600 / mayor
        let vista = pagina.thumbnail(of: CGSize(width: caja.width * escala, height: caja.height * escala), for: .mediaBox)
        if largoBase64(datos.count) <= LimitesRecinto.maxBase64 {
            return PlanoListo(
                archivo: "data:application/pdf;base64," + datos.base64EncodedString(), vista: vista, nombre: nombre,
                esPDF: true, megas: megas(datos.count))
        }
        // Un PDF pesado: se manda la imagen de su primera página.
        let grande = pagina.thumbnail(of: CGSize(width: caja.width * (2200 / mayor), height: caja.height * (2200 / mayor)), for: .mediaBox)
        guard let r = jpeg(grande) else { throw ErrorPlano.muyPesado }
        return PlanoListo(archivo: r.texto, vista: vista, nombre: nombre, esPDF: false, megas: megas(r.bytes))
    }

    /// Lee un archivo de «Archivos» (PDF o imagen). La persona ya dio acceso a la URL; aquí se abre y se cierra.
    static func desdeArchivo(_ url: URL) async throws -> PlanoListo {
        let abierto = url.startAccessingSecurityScopedResource()
        defer { if abierto { url.stopAccessingSecurityScopedResource() } }
        let datos = try Data(contentsOf: url)
        let nombre = url.lastPathComponent
        let extensionArchivo = url.pathExtension.lowercased()
        return try await Task.detached(priority: .userInitiated) { () throws -> PlanoListo in
            if extensionArchivo == "pdf" || datos.prefix(4) == Data("%PDF".utf8) {
                return try PreparadorPlano.desdePDF(datos, nombre: nombre)
            }
            guard let imagen = UIImage(data: datos) else { throw ErrorPlano.noSePudoLeer }
            return try PreparadorPlano.desdeImagen(imagen, nombre: nombre)
        }.value
    }

    static func desdeDatosDeFoto(_ datos: Data, nombre: String) async throws -> PlanoListo {
        try await Task.detached(priority: .userInitiated) { () throws -> PlanoListo in
            guard let imagen = UIImage(data: datos) else { throw ErrorPlano.noSePudoLeer }
            return try PreparadorPlano.desdeImagen(imagen, nombre: nombre)
        }.value
    }

    static func desdeEscaneo(_ imagen: UIImage) async throws -> PlanoListo {
        try await Task.detached(priority: .userInitiated) { () throws -> PlanoListo in
            try PreparadorPlano.desdeImagen(imagen, nombre: "Plano escaneado")
        }.value
    }

    private static func megas(_ bytes: Int) -> String {
        String(format: "%.1f", Double(bytes) / 1_048_576)
    }
}
