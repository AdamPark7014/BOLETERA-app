import PhotosUI
import SwiftUI

/// La foto de un artista o el logo desde la fototeca: se reduce, se sube y su ruta queda en la ficha (falta guardar).
/// Gemela de `ImagenDeFicha.kt`.
@MainActor
struct V4AdminImagenDeFicha: View {
    enum Uso: String { case artista, logo }

    let uso: Uso
    let textoElegir: String
    let servicio: MiOrganizacionServicio
    let accion: AdminEvEditarAccion
    @Binding var valor: String

    @State private var elegida: PhotosPickerItem?
    @State private var abierta = false

    var body: some View {
        HStack(spacing: V4Espacio.s2) {
            V4Boton(
                titulo: valor.isEmpty ? textoElegir : "Cambiar imagen", glifo: "image", estilo: .secundario, alto: 48,
                cargando: accion.trabajando) { abierta = true }
            if !valor.isEmpty {
                V4BotonRedondo(glifo: "trash", etiqueta: "Quitar imagen", lado: 48) { valor = "" }
            }
        }
        .disabled(accion.trabajando)
        .photosPicker(isPresented: $abierta, selection: $elegida, matching: .images)
        .onChange(of: elegida) { (_: PhotosPickerItem?, nueva: PhotosPickerItem?) in
            guard let nueva else { return }
            elegida = nil
            Task { await subir(nueva) }
        }
    }

    private func subir(_ item: PhotosPickerItem) async {
        _ = await accion.correr {
            guard let datos = try? await item.loadTransferable(type: Data.self), let foto = UIImage(data: datos),
                let lista = AdminEvImagenLogica.preparar(foto, conTransparencia: uso == .logo)
            else { throw ImagenDeFichaError.noSePudoAbrir }
            valor = try await servicio.subirImagen(uso.rawValue, lista)
        }
    }

    /// Una imagen subida aquí se ve, no se lee: el campo del enlace solo sale para las que viven en otro sitio.
    static func esSubida(_ valor: String) -> Bool { valor.hasPrefix("/media/") }
}

enum ImagenDeFichaError: LocalizedError {
    case noSePudoAbrir
    var errorDescription: String? { "No pudimos abrir esa imagen. Elige otra." }
}
