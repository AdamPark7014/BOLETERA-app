import ImageIO
import SwiftUI
import UIKit

// La carga de fotos de la app. `AsyncImage` bajaba el archivo entero, lo dejaba completo en memoria y lo volvía a pedir cada vez que la fila
// regresaba a la pantalla; aquí se guarda ya reducido a lo que mide en pantalla y vuelve al instante.

/// Baja, reduce y guarda fotos. Memoria para lo que se acaba de ver y disco (`URLCache`) para no volver a bajarlo mañana.
enum V4FotoCache {

    private static let memoria: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.totalCostLimit = 96 * 1024 * 1024
        return c
    }()

    private static let sesion: URLSession = {
        let configuracion = URLSessionConfiguration.default
        configuracion.urlCache = URLCache(memoryCapacity: 8 * 1024 * 1024, diskCapacity: 200 * 1024 * 1024)
        configuracion.timeoutIntervalForRequest = 20
        return URLSession(configuration: configuracion)
    }()

    /// Los píxeles del marco, en pasos de 64: un cambio de un punto en el ancho no obliga a reducir la foto otra vez.
    static func escalon(_ marco: CGSize, escala: CGFloat) -> CGSize {
        func paso(_ v: CGFloat) -> CGFloat { (max(v, 1) * max(escala, 1) / 64).rounded(.up) * 64 }
        return CGSize(width: paso(marco.width), height: paso(marco.height))
    }

    static func clave(_ url: URL, _ pixeles: CGSize) -> String {
        "\(url.absoluteString)|\(Int(pixeles.width))x\(Int(pixeles.height))"
    }

    static func guardada(_ clave: String) -> UIImage? { memoria.object(forKey: clave as NSString) }

    /// Baja la foto hasta en tres intentos. Si la fila sale de la pantalla la tarea se cancela y la bajada también: al desplazar rápido una
    /// lista larga no se acumulan carteles que ya nadie ve.
    static func cargar(_ url: URL, pixeles: CGSize) async -> UIImage? {
        let clave: String = clave(url, pixeles)
        for intento in 0..<3 {
            if intento > 0 { try? await Task.sleep(nanoseconds: UInt64(400_000_000 * intento)) }
            if Task.isCancelled { return nil }
            guard let (datos, respuesta) = try? await sesion.data(from: url) else { continue }
            if let http = respuesta as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                // Un archivo que no existe no va a aparecer por insistir.
                if (400..<500).contains(http.statusCode), http.statusCode != 408, http.statusCode != 429 { return nil }
                continue
            }
            guard let foto = reducir(datos, pixeles: pixeles) else { return nil }
            memoria.setObject(foto, forKey: clave as NSString, cost: Int(foto.size.width * foto.size.height * 4))
            return foto
        }
        return nil
    }

    /// El lado largo que debe tener la foto para CUBRIR el marco sin perder nitidez; nunca más que el original.
    static func ladoLargo(original: CGSize, pixeles: CGSize) -> CGFloat {
        guard original.width > 0, original.height > 0 else { return max(pixeles.width, pixeles.height) }
        let escala: CGFloat = max(pixeles.width / original.width, pixeles.height / original.height)
        return (max(original.width, original.height) * min(escala, 1)).rounded(.up)
    }

    /// Decodifica ya reducida, sin abrir el archivo entero en memoria.
    static func reducir(_ datos: Data, pixeles: CGSize) -> UIImage? {
        guard let fuente = CGImageSourceCreateWithData(datos as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let propiedades = CGImageSourceCopyPropertiesAtIndex(fuente, 0, nil) as? [CFString: Any]
        let ancho: CGFloat = CGFloat((propiedades?[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue ?? 0)
        let alto: CGFloat = CGFloat((propiedades?[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue ?? 0)
        // Orientaciones 5 a 8: el archivo viene acostado y se endereza al decodificar.
        let girada: Bool = ((propiedades?[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1) >= 5
        let original: CGSize = girada ? CGSize(width: alto, height: ancho) : CGSize(width: ancho, height: alto)
        let opciones: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: Int(ladoLargo(original: original, pixeles: pixeles)),
        ]
        guard let imagen = CGImageSourceCreateThumbnailAtIndex(fuente, 0, opciones as CFDictionary) else { return nil }
        return UIImage(cgImage: imagen)
    }
}

/// Una foto de la red con su respaldo. `respaldo(true)` = no se pudo cargar; `respaldo(false)` = viene en camino.
struct V4Foto<Contenido: View, Respaldo: View>: View {
    @Environment(\.displayScale) private var escala
    let url: URL
    let marco: CGSize
    @ViewBuilder let contenido: (Image) -> Contenido
    @ViewBuilder let respaldo: (Bool) -> Respaldo

    @State private var foto: UIImage?
    /// De qué dirección es `foto`: una fila reciclada no enseña el cartel del evento anterior.
    @State private var fotoDe: URL?
    @State private var fallo = false

    var body: some View {
        let pixeles: CGSize = V4FotoCache.escalon(marco, escala: escala)
        let clave: String = V4FotoCache.clave(url, pixeles)
        let mostrada: UIImage? = V4FotoCache.guardada(clave) ?? (fotoDe == url ? foto : nil)
        ZStack(alignment: .topLeading) {
            if let mostrada {
                contenido(Image(uiImage: mostrada)).transition(.opacity)
            } else {
                respaldo(fallo).transition(.opacity)
            }
        }
        .task(id: clave) {
            guard marco.width > 0, marco.height > 0 else { return }
            if let lista = V4FotoCache.guardada(clave) {
                foto = lista
                fotoDe = url
                return
            }
            fallo = false
            let bajada: UIImage? = await V4FotoCache.cargar(url, pixeles: pixeles)
            if Task.isCancelled { return }
            withAnimation(V4Mov.suave) {
                if let bajada {
                    foto = bajada
                    fotoDe = url
                } else if fotoDe != url {
                    fallo = true
                }
            }
        }
    }
}
