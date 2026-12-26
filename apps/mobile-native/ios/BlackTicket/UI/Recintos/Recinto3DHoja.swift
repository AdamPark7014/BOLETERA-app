import SwiftUI

// «Ver en 3D» de un recinto: el visor de `UI/Visor3D` dibuja el mapa que está en pantalla. Si hay una propuesta de la IA sin
// aplicar, se ve ESA (para decidir antes de aplicarla); si hay cambios sin guardar, se ven esos. No hay que guardar primero.
//
// El visor no cobra ni vende: aquí solo se recorre la sala. Sin precios ni asientos vendidos (eso es de un evento).

struct Recinto3DHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @StateObject private var control = ControlVisor3D()

    let nombre: String
    /// El mapa tal como se ve en pantalla (propuesta o mapa de trabajo).
    let doc: MapaDoc
    let origen: Origen

    enum Origen {
        case guardado
        case sinGuardar
        case propuesta

        var texto: String {
            switch self {
            case .guardado: return "Mapa en 3D"
            case .sinGuardar: return "Con tus cambios sin guardar"
            case .propuesta: return "Propuesta sin aplicar"
            }
        }
    }

    private enum Fase {
        case armando
        case listo(DatosVisor3D)
        case fallo
    }

    @State private var fase: Fase = .armando

    var body: some View {
        VStack(spacing: 0) {
            V4MapaCabecera(
                titulo: nombre, subtitulo: origen.texto, en3D: true, alVolver: { cerrar() },
                alRestablecer: estaListo ? { control.recentrar() } : nil)
            contenido
        }
        .background(piel.v4.bg.ignoresSafeArea())
        .task { await armar() }
    }

    private var estaListo: Bool {
        if case .listo = fase { return true }
        return false
    }

    @ViewBuilder
    private var contenido: some View {
        switch fase {
        case .armando:
            EstadoCargandoView(texto: "Armando el 3D…").frame(maxWidth: .infinity, maxHeight: .infinity)
        case .fallo:
            EstadoErrorView(mensaje: "No se pudo armar el 3D de este mapa. Vuelve al plano e inténtalo otra vez.") { fase = .armando; Task { await armar() } }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .listo(let datos):
            Visor3D(datos: datos, control: control, alVerPlano: { cerrar() }, gestos: .siempre, conCapas: false)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    /// El mapa puede pesar varios MB: se vuelve texto fuera del hilo principal.
    private func armar() async {
        let mapa = doc
        let texto = await Task.detached(priority: .userInitiated) { () -> String? in
            let objeto = mapa.json()
            guard JSONSerialization.isValidJSONObject(objeto), let datos = try? JSONSerialization.data(withJSONObject: objeto) else { return nil }
            return String(data: datos, encoding: .utf8)
        }.value
        if Task.isCancelled { return }
        if let texto, !mapa.secciones.isEmpty {
            fase = .listo(DatosVisor3D(seatMapJson: texto))
        } else {
            fase = .fallo
        }
    }
}
