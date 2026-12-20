import ImageIO
import SwiftUI
import UIKit

// El cartel (póster) de un evento para el panel: miniatura 3:4 con la fecha como etiqueta, carga perezosa con caché y un
// respaldo con el monograma del evento cuando no hay imagen o no se pudo bajar. Lo usan la lista de Eventos, el detalle del
// evento y «Eventos en riesgo» de Hoy.

// MARK: Caché

/// Bajar y guardar miniaturas. Dos capas: la memoria (`NSCache`, rápida al desplazar la lista) y el disco (`URLCache`, para
/// que al volver a abrir la app no se vuelvan a bajar). Se reduce la imagen al tamaño de la miniatura al decodificarla: un
/// cartel de 3000 px no se queda entero en memoria por una miniatura de 64 pt.
final class AdminCartelCache: @unchecked Sendable {
    static let compartido = AdminCartelCache()

    private let memoria = NSCache<NSURL, UIImage>()
    private let sesion: URLSession
    /// Las bajadas en curso: dos filas que piden el mismo cartel esperan la misma respuesta.
    private let candado = NSLock()
    private var enCurso: [URL: Task<UIImage?, Never>] = [:]

    init() {
        memoria.countLimit = 150
        let configuracion = URLSessionConfiguration.default
        configuracion.urlCache = URLCache(memoryCapacity: 8 * 1024 * 1024, diskCapacity: 80 * 1024 * 1024)
        configuracion.requestCachePolicy = .returnCacheDataElseLoad
        configuracion.timeoutIntervalForRequest = 15
        configuracion.waitsForConnectivity = false
        self.sesion = URLSession(configuration: configuracion)
    }

    /// Lo que ya está en memoria, sin esperar nada: así una fila que vuelve a verse no parpadea.
    func enMemoria(_ url: URL) -> UIImage? {
        memoria.object(forKey: url as NSURL)
    }

    /// La miniatura de `url`, de la memoria, del disco o de la red. `nil` si no se pudo (sin señal, 404, no es imagen).
    func cargar(_ url: URL, ladoMaximo: CGFloat) async -> UIImage? {
        if let guardada = enMemoria(url) { return guardada }
        let tarea: Task<UIImage?, Never> = tareaPara(url, ladoMaximo: ladoMaximo)
        return await tarea.value
    }

    private func tareaPara(_ url: URL, ladoMaximo: CGFloat) -> Task<UIImage?, Never> {
        candado.lock()
        defer { candado.unlock() }
        if let existente = enCurso[url] { return existente }
        let nueva = Task<UIImage?, Never> { [sesion] in
            let imagen: UIImage? = await AdminCartelCache.bajar(url, sesion: sesion, ladoMaximo: ladoMaximo)
            return imagen
        }
        enCurso[url] = nueva
        return nueva
    }

    private static func bajar(_ url: URL, sesion: URLSession, ladoMaximo: CGFloat) async -> UIImage? {
        let resultado: UIImage?
        do {
            let (datos, respuesta) = try await sesion.data(from: url)
            if let http = respuesta as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                resultado = nil
            } else {
                resultado = AdminCartelCache.reducir(datos, ladoMaximo: ladoMaximo)
            }
        } catch {
            resultado = nil
        }
        AdminCartelCache.compartido.terminar(url, imagen: resultado)
        return resultado
    }

    private func terminar(_ url: URL, imagen: UIImage?) {
        if let imagen { memoria.setObject(imagen, forKey: url as NSURL) }
        candado.lock()
        enCurso[url] = nil
        candado.unlock()
    }

    /// Decodifica reduciendo: el lado largo no pasa de `ladoMaximo` píxeles.
    static func reducir(_ datos: Data, ladoMaximo: CGFloat) -> UIImage? {
        let opcionesFuente: [CFString: Any] = [kCGImageSourceShouldCache: false]
        guard let fuente = CGImageSourceCreateWithData(datos as CFData, opcionesFuente as CFDictionary) else { return nil }
        let opcionesMiniatura: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: max(ladoMaximo, 32),
        ]
        guard let imagen = CGImageSourceCreateThumbnailAtIndex(fuente, 0, opcionesMiniatura as CFDictionary) else { return nil }
        return UIImage(cgImage: imagen)
    }
}

// MARK: Cálculos

enum AdminCartelLogica {
    /// El cartel mide 3:4 (ancho : alto). El alto sale del ancho.
    static func alto(paraAncho ancho: CGFloat) -> CGFloat {
        (ancho * 4 / 3).rounded()
    }

    /// El lado largo, en píxeles, que se pide al decodificar: el alto de la miniatura por la densidad de la pantalla (tope
    /// 3x), para que se vea nítida sin guardar la imagen entera.
    static func ladoEnPixeles(paraAncho ancho: CGFloat, densidad: CGFloat) -> CGFloat {
        alto(paraAncho: ancho) * min(max(densidad, 1), 3)
    }

    /// «20 DIC»: el día y el mes que lleva la etiqueta sobre el cartel; `nil` si el evento no trae fecha válida.
    static func etiquetaDeFecha(_ iso: String?) -> String? {
        guard let partes = AdminFormato.diaYMes(iso) else { return nil }
        let dia: String = partes.dia.trimmingCharacters(in: .whitespaces)
        let mes: String = partes.mes.trimmingCharacters(in: .whitespaces)
        if dia.isEmpty || mes.isEmpty { return nil }
        return "\(dia) \(mes.uppercased())"
    }
}

// MARK: Vistas

/// El cartel solo, sin etiqueta. Mientras baja o si falla, el monograma del evento (nunca un hueco ni un ícono suelto).
struct AdminCartel: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var densidad
    let id: String
    let titulo: String
    let imagen: String?
    /// Ancho en puntos; el alto sale de 3:4.
    var ancho: CGFloat = 64
    var radio: CGFloat = BtRadio.sm

    @State private var bajada: UIImage?

    private var url: URL? { Configuracion.urlImagen(imagen) }

    var body: some View {
        let colores: BtColores = piel.bt
        let enMemoria: UIImage? = url.flatMap { (u: URL) -> UIImage? in AdminCartelCache.compartido.enMemoria(u) }
        let mostrada: UIImage? = bajada ?? enMemoria
        let forma = RoundedRectangle(cornerRadius: radio, style: .continuous)
        ZStack {
            BtCartelReserva(id: id, titulo: titulo)
            if let mostrada {
                Image(uiImage: mostrada)
                    .resizable()
                    .scaledToFill()
                    .transition(.opacity)
            }
        }
        .frame(width: ancho, height: AdminCartelLogica.alto(paraAncho: ancho))
        .clipShape(forma)
        .overlay(forma.stroke(colores.hairline, lineWidth: 1))
        .animation(.easeOut(duration: 0.18), value: mostrada != nil)
        .task(id: url) {
            guard let url else {
                bajada = nil
                return
            }
            if AdminCartelCache.compartido.enMemoria(url) != nil { return }
            let lado: CGFloat = AdminCartelLogica.ladoEnPixeles(paraAncho: ancho, densidad: densidad)
            bajada = await AdminCartelCache.compartido.cargar(url, ladoMaximo: lado)
        }
        .accessibilityHidden(true)
    }
}

/// El cartel con la fecha del evento como etiqueta pegada abajo («20 DIC»). La fecha ya no es un cuadro aparte: va sobre el
/// arte, y el texto de al lado sigue diciéndola completa.
struct AdminCartelEvento: View {
    let id: String
    let titulo: String
    let imagen: String?
    let iso: String?
    var ancho: CGFloat = 64
    var radio: CGFloat = BtRadio.sm

    var body: some View {
        let etiqueta: String? = AdminCartelLogica.etiquetaDeFecha(iso)
        AdminCartel(id: id, titulo: titulo, imagen: imagen, ancho: ancho, radio: radio)
            .overlay(alignment: .bottom) {
                if let etiqueta {
                    // Siempre oscura sobre el arte, en Noche y en Marfil: lo que importa es leerse sobre una foto.
                    let noche: BtColores = BtTemas.noche
                    Text(etiqueta)
                        .font(BtFuente.captionSemibold)
                        .foregroundStyle(noche.text1)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .padding(.horizontal, 4)
                        .frame(maxWidth: .infinity, minHeight: 20)
                        .background(noche.canvas.opacity(0.78))
                        .clipShape(
                            UnevenRoundedRectangle(
                                bottomLeadingRadius: radio, bottomTrailingRadius: radio, style: .continuous))
                        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                }
            }
    }
}
