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
/// `RootView` la monta sin piel propia: `PuertaRaizView` le pone la suya (`conPielDePuerta()`) y aquí solo se lee `piel`.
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
            // Puerta v2: Noche por omisión y Marfil si se elige (la raíz de la app pone la piel azul de antes).
            .conPielDePuerta()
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
    @State var eligiendoTema = false

    /// Los cuatro destinos con el glifo del sistema v4 (barra flotante) y el símbolo de siempre para el riel de iPad y del teléfono acostado.
    static let destinos: [V4DestinoEquipo] = [
        V4DestinoEquipo(
            id: PuertaDestino.escanear.rawValue, titulo: "Escanear", glifo: "qr-code", simbolo: "qrcode.viewfinder",
            colorRiel: ColoresPuerta.escanear
        ),
        V4DestinoEquipo(
            id: PuertaDestino.enVivo.rawValue, titulo: "En vivo", glifo: "pulse", simbolo: "dot.radiowaves.left.and.right",
            colorRiel: ColoresPuerta.enVivo
        ),
        V4DestinoEquipo(
            id: PuertaDestino.buscar.rawValue, titulo: "Buscar", glifo: "magnifying-glass", simbolo: "magnifyingglass",
            colorRiel: ColoresPuerta.buscar
        ),
        V4DestinoEquipo(
            id: PuertaDestino.perfil.rawValue, titulo: "Perfil", glifo: "user-circle", simbolo: "person.crop.circle.fill",
            colorRiel: ColoresPuerta.perfil
        ),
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

    private var hojaPuertas: Binding<Bool> {
        Binding<Bool>(
            get: { modelo.mostrandoPuertas },
            set: { (nuevo: Bool) in modelo.mostrandoPuertas = nuevo }
        )
    }

    private var hojaCodigo: Binding<Bool> {
        Binding<Bool>(
            get: { modelo.mostrandoCodigo },
            set: { (nuevo: Bool) in modelo.mostrandoCodigo = nuevo }
        )
    }

    var body: some View {
        V4MarcoEquipo(destinos: Self.destinos, seleccion: $seleccion) {
            // El contenido vuelve a los valores normales de texto: el tope de abajo es solo para los rótulos de la barra.
            destinoActual
                .lineLimit(nil)
                .minimumScaleFactor(1)
        }
        // Los rótulos de las pestañas (y del riel) van en UNA línea: con letra enorme «Escanear» se partía en «Escanea/r». Se
        // achican hasta 0.75 (con el tope de 1.3× de la barra, 16 pt × 1.35 × 0.75 ≈ 16 pt: nunca por debajo del mínimo).
        // `lineLimit` y `minimumScaleFactor` se heredan por el entorno; la barra vive en `MarcoConBarra` (Comun), que no se toca.
        .lineLimit(1)
        .minimumScaleFactor(PestanasPuertaR8.escalaMinimaDeRotulo)
        .overlay { DestelloPuertaView(veredicto: modelo.veredicto) }
        // El veredicto cubre TODA la pantalla (también la barra de pestañas): se lee de lejos y no se confunde con nada.
        .overlay { capaVeredicto }
        .alert(
            "¿Dejar pasar a mano?",
            isPresented: confirmacionDejarPasar,
            presenting: modelo.porDejarPasar
        ) { veredicto in
            Button("Sí, dejar pasar") { modelo.confirmarDejarPasar(veredicto) }
            Button("No, volver", role: .cancel) { modelo.cancelarDejarPasar() }
        } message: { _ in
            Text("Queda registrado tu nombre, la hora y la puerta. Hazlo solo si revisaste el boleto en su app.")
        }
        .animation(.easeOut(duration: 0.18), value: modelo.veredicto?.id)
        .sheet(isPresented: hojaCambiarFuncion) {
            HojaCambiarFuncionPuertaView(modelo: modelo)
        }
        .sheet(isPresented: hojaHistorial) {
            HojaHistorialPuertaView(modelo: modelo)
        }
        .sheet(isPresented: hojaPuertas) {
            HojaPuertasPuertaView(modelo: modelo)
        }
        .sheet(isPresented: hojaCodigo) {
            HojaCodigoManualPuertaView(modelo: modelo)
        }
        .hojaEleccion($eligiendoTema, titulo: "Tema de la puerta", opciones: opcionesDeTema) { (opcion: OpcionHoja) in
            Apariencia.compartida.elegir(opcion.clave == "claro" ? ModoApariencia.claro : ModoApariencia.oscuro)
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
                    cifras: [],
                    gruposExtra: gruposDePerfil,
                    antesDeCerrarSesion: { await modelo.salirDeLaPuerta() },
                    avisoCierre: avisoDeCierre,
                    estiloV4: true,
                    extra: { AjustesEquipoView(detalleDeSonido: "Un tono al escanear: pasa, rechazo o aviso") }
                )
                .toolbar(.hidden, for: .navigationBar)
            }
        }
    }

    // MARK: Perfil de puerta

    /// Lo que se pierde al salir de la cuenta de la puerta (PU-20): los escaneos sin enviar, los pases que el servidor aún no
    /// cuenta y la lista sin señal del aparato. HONESTO (PU6-01): «Todo lo escaneado ya se envió» solo sin nada pendiente; es la
    /// misma cuenta del Perfil y de En vivo (`EnvioPuerta`). `nil` si no hay nada que decir.
    private var avisoDeCierre: String? {
        EnvioPuerta.avisoDeCierre(
            enCola: modelo.pendientes, sinConfirmar: modelo.sinConfirmar.total,
            hayLista: modelo.lista.tieneLista, aparato: TextosSalida.aparatoActual()
        )
    }

    /// Un renglón de datos de la sesión: todos con el mismo color de ícono (el del módulo Perfil), sin cuatro colores
    /// sin lógica (PU3-14).
    private func filaDeSesion(_ titulo: String, _ icono: String, _ valor: Int) -> DatosFila {
        DatosFila(
            titulo: titulo,
            icono: icono,
            valor: Formato.entero(valor),
            chevron: false,
            colorIcono: ColoresPuerta.perfil,
            valorDestacado: true
        )
    }

    /// «Esta sesión» (lo que hizo ESTE teléfono: escaneos, entradas, salidas, rechazos y el estado de envío, el mismo de
    /// En vivo y del encabezado) y «Función de hoy» (su nombre, sin repetir «Función», y el cambio de función, que pide
    /// confirmación). En vivo cuenta el evento completo y lo dice; aquí el título dice que es solo esta sesión (PU3-14).
    private var gruposDePerfil: [GrupoPerfil] {
        let r = modelo.resumen
        let envio = DatosFila(
            titulo: "Envío",
            icono: "arrow.triangle.2.circlepath",
            subtitulo: modelo.estadoDeEnvio,
            chevron: false,
            colorIcono: ColoresPuerta.perfil
        )
        let funcion = DatosFila(
            titulo: modelo.funcionActual?.titulo ?? "Sin elegir",
            icono: "ticket.fill",
            chevron: false,
            colorIcono: ColoresPuerta.perfil
        )
        let cambiar = DatosFila(
            titulo: "Cambiar de función",
            icono: "arrow.left.arrow.right",
            colorIcono: ColoresPuerta.perfil,
            accion: { modelo.confirmandoCambioFuncion = true }
        )
        let tema = DatosFila(
            titulo: "Tema",
            icono: "circle.lefthalf.filled",
            valor: temaActualEsMarfil ? "Marfil" : "Noche",
            colorIcono: ColoresPuerta.perfil,
            accion: { eligiendoTema = true }
        )
        var abrirPuertas: (() -> Void)? = nil
        if !modelo.puertas.isEmpty {
            abrirPuertas = { modelo.mostrandoPuertas = true }
        }
        let miPuerta = DatosFila(
            titulo: "Mi puerta",
            icono: "door.left.hand.open",
            valor: modelo.puertas.isEmpty ? "Sin puertas" : (modelo.puertaElegida?.nombre ?? "Elige tu puerta"),
            colorIcono: ColoresPuerta.perfil,
            accion: abrirPuertas
        )
        let filasDeSesion: [DatosFila] = [
            filaDeSesion("Escaneos", "qrcode.viewfinder", r.escaneos),
            filaDeSesion("Entradas", "arrow.down.circle.fill", r.entradas),
            filaDeSesion("Salidas", "arrow.up.circle.fill", r.salidas),
            filaDeSesion("Rechazos", "xmark.circle.fill", r.rechazos),
            envio,
        ]
        return [
            GrupoPerfil(titulo: PuertaFormatos.tituloDeSesion(aparato: TextosSalida.aparatoActual()), filas: filasDeSesion),
            GrupoPerfil(titulo: "Función de hoy", filas: [funcion, miPuerta, cambiar]),
            GrupoPerfil(titulo: "Pantalla", filas: [tema]),
        ]
    }

    /// ¿Se está viendo en Marfil? Sin elegir, Noche.
    private var temaActualEsMarfil: Bool {
        let apariencia: Apariencia = Apariencia.compartida
        return apariencia.eligio && apariencia.modo == .claro
    }

    private var opcionesDeTema: [OpcionHoja] {
        [
            OpcionHoja(
                clave: "oscuro", titulo: "Noche", detalle: "Fondo oscuro, para el evento de noche", elegida: !temaActualEsMarfil
            ),
            OpcionHoja(clave: "claro", titulo: "Marfil", detalle: "Fondo claro, como de día", elegida: temaActualEsMarfil),
        ]
    }

    private var confirmacionDejarPasar: Binding<Bool> {
        Binding(
            get: { modelo.porDejarPasar != nil },
            set: { presentada in if !presentada { modelo.cancelarDejarPasar() } }
        )
    }

    /// El veredicto va encima de todo (también de la barra) para que se vea desde cualquier pestaña.
    @ViewBuilder private var capaVeredicto: some View {
        if let actual = modelo.veredicto {
            VeredictoPuertaView(
                veredicto: actual,
                puertas: modelo.puertas,
                eventoTitulo: modelo.funcionActual?.titulo,
                contexto: ContextoDeVeredicto.linea(modo: actual.modoMostrado, puerta: modelo.puertaElegida?.nombre),
                alCerrar: { modelo.descartar(actual.id) },
                alDejarPasar: { modelo.pedirDejarPasar(actual.id) }
            )
                .transition(.opacity)
        }
    }
}
