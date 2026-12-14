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
/// `PuertaModelo` que está arriba de las pestañas, así cambiar de pestaña no los pierde. Lo mismo la lista de boletos
/// que se descarga para trabajar sin señal y lo escaneado sin señal que espera sincronizarse.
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
    @Environment(\.scenePhase) var fase
    @State var seleccion: String = PuertaDestino.escanear.rawValue
    @State var modelo = PuertaModelo()
    @State var red = MonitorRedPuerta()

    static let items: [ItemPestana] = [
        ItemPestana(id: PuertaDestino.escanear.rawValue, titulo: "Escanear", icono: "qrcode.viewfinder", color: ColoresPuerta.escanear),
        ItemPestana(id: PuertaDestino.enVivo.rawValue, titulo: "En vivo", icono: "dot.radiowaves.left.and.right", color: ColoresPuerta.enVivo),
        ItemPestana(id: PuertaDestino.buscar.rawValue, titulo: "Buscar", icono: "magnifyingglass", color: ColoresPuerta.buscar),
        ItemPestana(id: PuertaDestino.perfil.rawValue, titulo: "Perfil", icono: "person.crop.circle.fill", color: ColoresPuerta.perfil),
    ]

    private var hojaCambiarFuncion: Binding<Bool> {
        Binding<Bool>(
            get: { modelo.confirmandoCambioFuncion },
            set: { (nuevo: Bool) in modelo.confirmandoCambioFuncion = nuevo }
        )
    }

    private var hojaHistorial: Binding<Bool> {
        Binding<Bool>(
            get: { modelo.mostrandoHistorial },
            set: { (nuevo: Bool) in modelo.mostrandoHistorial = nuevo }
        )
    }

    var body: some View {
        MarcoConBarra(items: Self.items, seleccion: $seleccion, alto: 60, tamanoTexto: 13, tamanoIcono: 24) {
            destinoActual
        }
        .overlay { DestelloPuertaView(veredicto: modelo.veredicto) }
        .overlay(alignment: .bottom) { capaVeredicto }
        .animation(.easeOut(duration: 0.22), value: modelo.veredicto?.id)
        .sheet(isPresented: hojaCambiarFuncion) {
            HojaCambiarFuncionPuertaView(modelo: modelo)
        }
        .sheet(isPresented: hojaHistorial) {
            HojaHistorialPuertaView(modelo: modelo)
        }
        .task {
            await modelo.iniciar(api: sesion.api, usuarioId: sesion.usuario?.id ?? "sin-cuenta")
            // Ya con la sesión puesta: lo vencido se borra y, si hace falta, las claves se piden otra vez.
            modelo.alReanudar()
        }
        .onAppear {
            red.iniciar(alCambiar: { (hay: Bool) in modelo.cambioDeRed(hay) })
            modelo.alReanudar()
        }
        .onDisappear {
            red.detener()
        }
        .onChange(of: fase) { _, nueva in
            // Al volver a primer plano se revisa la hora de las claves contra el reloj real.
            if nueva == .active { modelo.alReanudar() }
        }
        .onChange(of: modelo.eventoId) { _, nueva in
            // Sin función elegida solo Escanear tiene la lista para elegir una: se vuelve ahí.
            if nueva == nil { seleccion = PuertaDestino.escanear.rawValue }
        }
    }

    /// Solo vive la pestaña activa: la cámara se apaga al salir de Escanear y En vivo deja de consultar.
    /// Cada destino lleva su propio `NavigationStack`.
    @ViewBuilder private var destinoActual: some View {
        switch PuertaDestino(rawValue: seleccion) ?? .escanear {
        case .escanear:
            PuertaEscanerView(modelo: modelo, irABuscar: { seleccion = PuertaDestino.buscar.rawValue })
        case .enVivo:
            PuertaEnVivoView(modelo: modelo)
        case .buscar:
            PuertaBuscarView(modelo: modelo)
        case .perfil:
            NavigationStack {
                PerfilEquipoView(
                    escala: 1.1,
                    cifras: cifrasDePerfil,
                    gruposExtra: gruposDePerfil,
                    antesDeCerrarSesion: { await modelo.salirDeLaPuerta() },
                    avisoCierre: avisoDeCierre,
                    extra: { AjustesEquipoView(detalleDeSonido: "Un tono al escanear: pasa, rechazo o aviso") }
                )
                .toolbar(.hidden, for: .navigationBar)
            }
        }
    }

    // MARK: Perfil de puerta

    /// Lo que se pierde al salir de la cuenta de la puerta: los escaneos sin enviar y la lista sin señal del aparato
    /// (PU-20). `nil` si no hay nada que perder.
    private var avisoDeCierre: String? {
        ReglasPuerta.avisoDeCierre(
            pendientes: modelo.pendientes, hayLista: modelo.lista.tieneLista, aparato: TextosSalida.aparatoActual()
        )
    }

    /// Las cifras del perfil son las de esta sesión de puerta (el perfil admite tres).
    private var cifrasDePerfil: [CifraPerfil] {
        let r = modelo.resumen
        return [
            CifraPerfil(valor: Formato.entero(r.escaneos), etiqueta: "Escaneos"),
            CifraPerfil(valor: Formato.entero(r.entradas), etiqueta: "Entradas"),
            CifraPerfil(valor: Formato.entero(r.rechazos), etiqueta: "Rechazos"),
        ]
    }

    /// La función, las salidas y UN solo estado de envío (el mismo de En vivo y del encabezado); y el cambio de función,
    /// que pide confirmación.
    private var gruposDePerfil: [GrupoPerfil] {
        let pendientes = modelo.pendientes
        let envio = DatosFila(
            titulo: "Envío",
            icono: "arrow.triangle.2.circlepath",
            subtitulo: modelo.estadoDeEnvio,
            chevron: false,
            colorIcono: pendientes > 0 ? ColoresPuerta.marcoAviso : ColoresPuerta.enVivo
        )
        let funcion = DatosFila(
            titulo: "Función",
            icono: "ticket.fill",
            subtitulo: modelo.funcionActual?.titulo,
            valor: modelo.funcionActual == nil ? "Sin elegir" : nil,
            chevron: false,
            colorIcono: ColoresPuerta.fondoPase
        )
        let salidas = DatosFila(
            titulo: "Salidas",
            icono: "arrow.up.circle.fill",
            valor: Formato.entero(modelo.resumen.salidas),
            chevron: false,
            colorIcono: ColoresPuerta.fondoAviso
        )
        let cambiar = DatosFila(
            titulo: "Cambiar de función",
            icono: "arrow.left.arrow.right",
            colorIcono: ColoresPuerta.perfil,
            accion: { modelo.confirmandoCambioFuncion = true }
        )
        return [
            GrupoPerfil(titulo: "Esta puerta", filas: [funcion, salidas, envio]),
            GrupoPerfil(titulo: nil, filas: [cambiar]),
        ]
    }

    /// El veredicto va encima de todo (también de la barra) para que se vea desde cualquier pestaña.
    @ViewBuilder private var capaVeredicto: some View {
        if let actual = modelo.veredicto {
            VeredictoPuertaView(veredicto: actual, alCerrar: { modelo.descartar(actual.id) })
                .transition(.move(edge: .bottom))
        }
    }
}
