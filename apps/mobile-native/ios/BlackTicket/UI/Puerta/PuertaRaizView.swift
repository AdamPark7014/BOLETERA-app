import SwiftUI

/// Los cuatro destinos de la barra inferior de la puerta.
enum PuertaDestino: String {
    case escanear
    case enVivo
    case buscar
    case perfil
}

/// Interfaz de la PUERTA: Escanear, En vivo, Buscar y Perfil.
///
/// `RootView` la monta con la piel Puerta ya aplicada (`.conPiel(.puerta)`); aquí solo se lee `piel`.
/// Necesita en el entorno el `SessionStore` (de ahí salen el cliente del API con la sesión abierta y el id de la cuenta).
///
/// La función elegida y el modo (Entrada/Salida) valen para Escanear, En vivo y Buscar: viven en un solo
/// `PuertaModelo` que está arriba de las pestañas, así cambiar de pestaña no los pierde.
@MainActor
struct PuertaRaizView: View {
    @Environment(SessionStore.self) var sesion

    init() {}

    var body: some View {
        // El `.id` crea un modelo nuevo si cambia la cuenta (otra persona entra en el mismo teléfono).
        PuertaContenedorView()
            .id(sesion.usuario?.id ?? "sin-cuenta")
    }
}

@MainActor
struct PuertaContenedorView: View {
    @Environment(SessionStore.self) var sesion
    @Environment(\.piel) var piel
    @State var seleccion: String = PuertaDestino.escanear.rawValue
    @State var modelo = PuertaModelo()

    static let items: [ItemPestana] = [
        ItemPestana(id: PuertaDestino.escanear.rawValue, titulo: "Escanear", icono: "qrcode.viewfinder", color: ColoresPuerta.escanear),
        ItemPestana(id: PuertaDestino.enVivo.rawValue, titulo: "En vivo", icono: "dot.radiowaves.left.and.right", color: ColoresPuerta.enVivo),
        ItemPestana(id: PuertaDestino.buscar.rawValue, titulo: "Buscar", icono: "magnifyingglass", color: ColoresPuerta.buscar),
        ItemPestana(id: PuertaDestino.perfil.rawValue, titulo: "Perfil", icono: "person.crop.circle.fill", color: ColoresPuerta.perfil),
    ]

    private var hojaFunciones: Binding<Bool> {
        Binding<Bool>(
            get: { modelo.mostrandoFunciones },
            set: { (nuevo: Bool) in modelo.mostrandoFunciones = nuevo }
        )
    }

    var body: some View {
        MarcoConBarra(items: Self.items, seleccion: $seleccion, alto: 60, tamanoTexto: 13, tamanoIcono: 24) {
            destinoActual
        }
        .overlay(alignment: .bottom) { capaVeredicto }
        .animation(.easeOut(duration: 0.22), value: modelo.veredicto?.id)
        .sheet(isPresented: hojaFunciones) {
            HojaFuncionesPuertaView(modelo: modelo)
        }
        .task {
            await modelo.iniciar(api: sesion.api, usuarioId: sesion.usuario?.id ?? "sin-cuenta")
        }
    }

    /// Solo vive la pestaña activa: la cámara se apaga al salir de Escanear y En vivo deja de consultar.
    /// Cada destino lleva su propio `NavigationStack`.
    @ViewBuilder private var destinoActual: some View {
        switch PuertaDestino(rawValue: seleccion) ?? .escanear {
        case .escanear:
            PuertaEscanerView(modelo: modelo)
        case .enVivo:
            PuertaEnVivoView(modelo: modelo)
        case .buscar:
            PuertaBuscarView(modelo: modelo)
        case .perfil:
            NavigationStack {
                PerfilEquipoView(escala: 1.1)
                    .toolbar(.hidden, for: .navigationBar)
            }
        }
    }

    /// El veredicto va encima de todo (también de la barra) para que se vea desde cualquier pestaña.
    @ViewBuilder private var capaVeredicto: some View {
        if let actual = modelo.veredicto {
            VeredictoPuertaView(veredicto: actual, alCerrar: { modelo.descartar(actual.id) })
                .transition(.move(edge: .bottom))
        }
    }
}
