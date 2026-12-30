import SwiftUI
import UIKit
import WebKit

// Visor 3D del recinto y «vista desde tu asiento» (la misma escena que la web, empaquetada DENTRO de la app).
// Gemelo de `ui/visor3d/Visor3D.kt` de Android. Uso mínimo (ver INTEGRAR.md):
//
//     @StateObject private var control = ControlVisor3D()
//     Visor3D(datos: datos, control: control, alVerPlano: { verPlano() }, alEvento: { … })
//
// La página (`Resources/Visor3D/index.html`, generada por `pnpm visor3d:movil`) se abre con `loadFileURL` desde el bundle:
// sin red (además, una regla de contenido bloquea cualquier http/https) y sin salir de su carpeta. La escena es nocturna
// en los dos temas (luces de sala sobre negro); los controles de encima son de la app y siguen el tema con los tokens v2.

// MARK: Estado y control

enum FaseVisor3D: Equatable {
    case cargando
    case listo
    case fallo(codigo: String, mensaje: String)
}

/// Los asientos libres de al lado del que se mira en «Desde tu asiento».
struct VecinosVisor3D: Equatable {
    let asientoId: String
    let anterior: String?
    let siguiente: String?
}

/// Qué hace la cámara por una orden de `ControlVisor3D.moverCamara`.
enum EstadoCamaraVisor3D: Equatable {
    /// Ninguna orden (la cámara de siempre).
    case quieta
    case volando(destino: DestinoCamaraVisor3D, id: String?)
    case llego(destino: DestinoCamaraVisor3D, id: String?)
}

enum GestosVisor3D {
    /// El visor se queda con el arrastre y el pellizco (pantalla completa, hoja del mapa).
    case siempre
    /// Dentro de una página con scroll: no estorba hasta que la persona toca «Explorar en 3D».
    case tocarParaExplorar
}

/// Manda órdenes al visor y enseña su estado. Se guarda con `@StateObject` y se pasa a `Visor3D`; todo se usa desde el hilo
/// principal (la interfaz y los avisos de WebKit). Si una orden llega antes de que la página esté lista, se guarda y sale en orden.
final class ControlVisor3D: ObservableObject {
    @Published private(set) var fase: FaseVisor3D = .cargando
    @Published private(set) var modo: ModoVisor3D = .orbit
    @Published private(set) var asientoId: String?
    /// Los asientos libres de al lado del de «Desde tu asiento» (lo dice la página con cada cambio); `nil` fuera de esa vista o mientras llega.
    @Published private(set) var vecinos: VecinosVisor3D?
    /// Lo que hace la cámara por una orden de `moverCamara`: quieta (la de siempre), volando a un destino o ya llegada.
    @Published private(set) var camara: EstadoCamaraVisor3D = .quieta
    @Published private(set) var calidad: CalidadVisor3D = .media
    @Published private(set) var capa: CapaVisor3D = .zonas
    /// Sube con cada «reintentar»: la vista web se arma de nuevo.
    @Published private(set) var generacion = 0
    /// El lienzo ya tiene píxeles con luz (lo mide la página). `listo` solo dice que el lienzo existe: sin esto puede haber un negro.
    @Published private(set) var hayPrimerCuadro = false
    /// La vista web está oculta (otra pantalla encima, app en segundo plano): los tiempos de espera no corren.
    fileprivate(set) var estaOculto = false
    /// La captura de la vista web mostró una escena (no un fondo liso): lo que ve la persona manda sobre la medición de la página.
    @Published private(set) var capturaConEscena = false

    /// La sala se ve: es lo que quita la señal de carga y enciende los controles de encima (`listo` solo dice que el lienzo existe).
    var escenaALaVista: Bool { fase == .listo && (hayPrimerCuadro || capturaConEscena) }

    /// Falta algo por ver y no ha fallado: se deja la señal de carga.
    fileprivate var esperandoImagen: Bool {
        if case .fallo = fase { return false }
        return !escenaALaVista
    }

    fileprivate weak var vista: WKWebView?
    fileprivate var jsonPendiente: String?
    private var puenteListo = false
    @Published private var cargaEnviada = false
    private var cola: [String] = []

    /// Mirar el recinto desde ese asiento (la «vista desde tu asiento»).
    func verDesdeAsiento(_ asientoId: String) {
        modo = .seat
        self.asientoId = asientoId
        vecinos = nil
        camara = .quieta
        ejecutar(PuenteVisor3D.jsModo(.seat, asientoId: asientoId))
    }

    /// Volver a la vista general del recinto.
    func verRecinto() {
        modo = .orbit
        asientoId = nil
        vecinos = nil
        camara = .quieta
        ejecutar(PuenteVisor3D.jsModo(.orbit, asientoId: nil))
    }

    /// «Asiento anterior» (−1) o «siguiente» (+1) en «Desde tu asiento»: el asiento LIBRE de al lado en la misma fila. La página mueve
    /// la cámara y avisa el asiento nuevo y sus vecinos; no se cambia nada aquí hasta que lo diga.
    func irAlVecino(_ paso: Int) { ejecutar(PuenteVisor3D.jsIrAlVecino(paso)) }

    func resaltarZona(_ id: String?) { ejecutar(PuenteVisor3D.jsResaltarZona(id)) }

    // MARK: Puente 1.2 (aditivo: sin usarlo, el visor se ve y se porta igual)

    /// Vuela la cámara (suave) al recinto, a una zona, a un asiento o a la vista desde el asiento. La página avisa cuándo empieza y cuándo llega
    /// (`camara`). Con «Reducir movimiento» del teléfono salta sin volar.
    func moverCamara(_ destino: DestinoCamaraVisor3D, id: String? = nil, ms: Int? = nil, cenital: Bool = false, subir: Double? = nil) {
        camara = .volando(destino: destino, id: id)
        ejecutar(PuenteVisor3D.jsCamara(destino, id: id, ms: ms, cenital: cenital, subir: subir))
    }

    /// Enciende una zona (id de oferta, de sección o `zone`) y apaga las demás; `nil` quita el enfoque.
    func enfocarZona(_ id: String?, atenuar: Double? = nil) { ejecutar(PuenteVisor3D.jsEnfocarZona(id, atenuar: atenuar)) }

    /// Quita de la cancha lo que cruza la vista (poste y marcador del centro, aro cercano). Reemplaza lo anterior: sin argumentos, lo muestra todo.
    func ocultar(mastil: Bool = false, marcador: Bool = false, aroCercano: Bool = false) {
        ejecutar(PuenteVisor3D.jsOcultar(mastil: mastil, marcador: marcador, aroCercano: aroCercano))
    }

    /// Fondo, luz, materiales y efectos: la escena de siempre (`.noche`) o la clara (`.papel`).
    func elegirEscena(_ escena: EscenaVisor3D) { ejecutar(PuenteVisor3D.jsEscena(escena)) }

    /// Qué hace tocar el recinto: elegir la butaca (`.asiento`, como siempre) o avisar su zona (`.zona`, llega `zonaElegida`).
    func alTocar(_ que: ToqueVisor3D) { ejecutar(PuenteVisor3D.jsAlTocar(que)) }

    /// `true` salta en vez de volar y apaga las animaciones; `false` vuela aunque el sistema pida menos; `nil` lo que diga el sistema.
    func movimientoReducido(_ valor: Bool?) { ejecutar(PuenteVisor3D.jsMovimientoReducido(valor)) }

    func elegirCalidad(_ nueva: CalidadVisor3D) {
        calidad = nueva
        ejecutar(PuenteVisor3D.jsCalidad(nueva))
    }

    func elegirCapa(_ nueva: CapaVisor3D) {
        capa = nueva
        ejecutar(PuenteVisor3D.jsCapa(nueva))
    }

    func elegirTema(_ tema: TemaVisor3D) { ejecutar(PuenteVisor3D.jsTema(tema)) }

    /// Los asientos que la compra ya tiene elegidos (se pintan como elegidos).
    func fijarSeleccion(_ ids: [String]) { ejecutar(PuenteVisor3D.jsSeleccion(ids)) }

    func recentrar() { ejecutar(PuenteVisor3D.jsRecentrar) }

    /// En la vista desde el asiento: voltear hacia atrás.
    func mirarAtras() { ejecutar(PuenteVisor3D.jsMirarAtras) }

    /// Arma otra vez el visor (tras un fallo).
    func reintentar() {
        DiagnosticoVisor3D.compartido.anotar("[app] se arma el visor otra vez (generación \(generacion + 1))")
        puenteListo = false
        cargaEnviada = false
        cola.removeAll()
        vista = nil
        hayPrimerCuadro = false
        capturaConEscena = false
        camara = .quieta
        fase = .cargando
        generacion += 1
    }

    /// El visor no sirve en este teléfono (la página lo dijo o pasó el tiempo sin que se viera nada): cae al respaldo o al plano.
    func caer(_ codigo: String, _ mensaje: String) {
        DiagnosticoVisor3D.compartido.anotar("[app] el visor cae: \(codigo) · \(mensaje)")
        fase = .fallo(codigo: codigo, mensaje: mensaje)
    }

    /// Una captura de lo que la vista web enseña, medida: dice si lo que ve la persona es un rectángulo negro. Solo deja un renglón en
    /// el diagnóstico (la decisión de caer la toma la página, que mide el búfer de WebGL).
    func medirPantalla(_ etiqueta: String) {
        guard let vista else { return }
        vista.takeSnapshot(with: nil) { [weak self] imagen, error in
            if let imagen, let m = MedidaDeImagen.de(imagen: imagen) {
                DiagnosticoVisor3D.compartido.anotar("[app] captura \(etiqueta): \(m.texto)\(m.esNegroOLiso ? " · NEGRO O LISO" : "")\(m.tieneEscena ? " · ESCENA VISIBLE" : "")")
                if m.tieneEscena { self?.capturaConEscena = true }
            } else {
                DiagnosticoVisor3D.compartido.anotar("[app] captura \(etiqueta): no se pudo (\(error?.localizedDescription ?? "sin imagen"))")
            }
        }
    }

    // MARK: Interno

    fileprivate var haEnviadoCarga: Bool { cargaEnviada }

    fileprivate func cargar(_ json: String) {
        jsonPendiente = json
        cargaEnviada = false
        if puenteListo { enviarCarga() }
    }

    private func enviarCarga() {
        guard let vista, let json = jsonPendiente else { return }
        vista.callAsyncJavaScript(PuenteVisor3D.jsCargar, arguments: ["json": json], in: nil, in: .page) { resultado in
            // Antes el resultado se tiraba: si `window.btVisor` no existía (el script no cargó) nadie se enteraba.
            if case let .failure(error) = resultado {
                DispatchQueue.main.async {
                    DiagnosticoVisor3D.compartido.anotar("[app] cargar el recinto en la página falló: \(error.localizedDescription)")
                }
            }
        }
        DiagnosticoVisor3D.compartido.anotar("[app] recinto enviado a la página (\(json.utf8.count / 1024) KB)")
        cargaEnviada = true
        let pendientes = cola
        cola.removeAll()
        for js in pendientes { vista.evaluateJavaScript(js, completionHandler: nil) }
    }

    private func ejecutar(_ js: String) {
        if let vista, puenteListo, cargaEnviada {
            vista.evaluateJavaScript(js, completionHandler: nil)
        } else {
            cola.append(js)
        }
    }

    func recibir(_ evento: EventoVisor3D) {
        switch evento {
        case .puente:
            puenteListo = true
            if jsonPendiente != nil { enviarCarga() }
        case let .listo(asientos, zonas, calidad, ms):
            self.calidad = calidad
            fase = .listo
            DiagnosticoVisor3D.compartido.anotar("[app] la página avisó listo: \(asientos) asientos, \(zonas) zonas, calidad \(calidad.rawValue), \(ms) ms")
        case let .modo(modo, asientoId):
            self.modo = modo
            if self.asientoId != asientoId || modo != .seat { vecinos = nil }
            self.asientoId = asientoId
        case let .vecinos(asientoId, anterior, siguiente):
            vecinos = VecinosVisor3D(asientoId: asientoId, anterior: anterior, siguiente: siguiente)
        case let .calidad(calidad, _):
            self.calidad = calidad
        case let .error(codigo, mensaje):
            DiagnosticoVisor3D.compartido.anotar("[página] error \(codigo): \(mensaje)")
            // Un veredicto de «no se ve nada» de la página no vale si la captura de la vista web SÍ muestra una escena.
            if capturaConEscena && PuenteVisor3D.esVeredictoDeLaPagina(codigo: codigo) {
                DiagnosticoVisor3D.compartido.anotar("[app] se ignora «\(codigo)»: la captura de la vista muestra la escena")
                return
            }
            if PuenteVisor3D.tiraElVisor(codigo: codigo) { fase = .fallo(codigo: codigo, mensaje: mensaje) }
        case let .sinWebGL(motivo):
            DiagnosticoVisor3D.compartido.anotar("[página] sin WebGL: \(motivo)")
            fase = .fallo(codigo: "sin-webgl", mensaje: motivo)
        case let .diagnostico(texto):
            DiagnosticoVisor3D.compartido.anotar("[página] \(texto)")
        case let .primerCuadro(ms, detalle):
            hayPrimerCuadro = true
            DiagnosticoVisor3D.compartido.anotar("[página] primer cuadro con imagen a los \(ms) ms · \(detalle)")
        case let .camaraInicio(destino, id, _):
            camara = .volando(destino: destino, id: id)
        case let .camaraLlego(destino, id, _, _, _):
            camara = .llego(destino: destino, id: id)
        case .asientoTocado, .zonaTocada, .zonaElegida:
            break
        }
    }

    fileprivate func fallo(_ codigo: String, _ mensaje: String) {
        DiagnosticoVisor3D.compartido.anotar("[app] fallo del visor: \(codigo) · \(mensaje) (fase \(fase))")
        if fase != .listo || codigo == "proceso-perdido" { fase = .fallo(codigo: codigo, mensaje: mensaje) }
    }

    fileprivate func fijarCapaYCalidad(de datos: DatosVisor3D) {
        modo = datos.modo
        asientoId = datos.asientoId
        capa = datos.capa
        calidad = datos.calidad
    }
}

// MARK: Vista

struct Visor3D: View {
    let datos: DatosVisor3D
    @ObservedObject var control: ControlVisor3D
    /// Se llama con cada aviso de la página (asiento tocado, pista tocada, listo…).
    var alEvento: (EventoVisor3D) -> Void = { _ in }
    /// Si no es `nil`, el visor enseña el segmentado «Plano · 3D»; este es el que se llama al tocar «Plano» (la pantalla dueña
    /// cambia al mapa 2D). También es el camino del respaldo si el 3D no abre.
    var alVerPlano: (() -> Void)? = nil
    /// Enseña «Desde tu asiento» (con `true`, usa el último asiento tocado o el de `datos.seleccion`).
    var puedeVerDesdeAsiento: Bool? = nil
    var gestos: GestosVisor3D = .siempre
    var mostrarControles = true
    /// Las capas «Precio» y «Ocupación». En el 3D de un recinto (sin evento) no hay ninguna de las dos: no se ofrecen.
    var conCapas = true
    /// `true` cuando el visor no se ve (otra pestaña, otra pantalla encima): se frena la escena y no gasta batería.
    var pausado = false
    /// La salida al plano cuando el 3D no abre o tarda: SIN pintar el segmentado «Plano · 3D» (la pantalla dueña ya lo tiene
    /// arriba del visor, como la ficha). Si `alVerPlano` existe, ese manda.
    var alSalirAlPlano: (() -> Void)? = nil
    /// Si no es `nil`, la pantalla dueña se encarga del fallo: cuando el 3D no abre o se ve en negro, este se llama (con el código y el
    /// mensaje del fallo) y ella pasa sola al plano con un aviso; el visor no pinta su propio respaldo.
    var alFallar: ((_ codigo: String, _ mensaje: String) -> Void)? = nil
    /// Si no es `nil`, un toque en la escena dormida (dentro de un scroll) llama a esto en vez de despertar el 3D en el sitio: la ficha
    /// abre el mapa a pantalla completa, donde el 3D se explora sin pelear con el desplazamiento.
    var alTocarEscena: (() -> Void)? = nil

    @Environment(\.piel) private var piel
    @Environment(\.scenePhase) private var escena
    @State private var ultimoAsiento: String?
    @State private var explorando = true

    private var colores: BtColores { piel.bt }

    private var salidaAlPlano: (() -> Void)? { alVerPlano ?? alSalirAlPlano }

    var body: some View {
        // La escena y, DEBAJO (no encima), la barra de controles: ningún botón tapa asientos, secciones ni texto del recinto.
        VStack(spacing: 0) {
            lienzoDelVisor
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .clipped()
            if mostrarControles, control.escenaALaVista {
                BarraVisor3D(
                    control: control,
                    colores: colores,
                    conCapas: conCapas,
                    alVerPlano: alVerPlano,
                    explorando: explorando,
                    puedeSoltar: gestos == .tocarParaExplorar,
                    alExplorar: { explorando = true },
                    alSoltar: { explorando = false },
                    puedeVerDesdeAsiento: (puedeVerDesdeAsiento ?? !datos.seleccion.isEmpty) || ultimoAsiento != nil || control.modo == .seat,
                    alVerDesdeAsiento: {
                        if let id = control.asientoId ?? ultimoAsiento ?? datos.seleccion.last { control.verDesdeAsiento(id) }
                    }
                )
            }
        }
        .background(BtFondoEscena.color)
        .clipped()
        .onAppear { explorando = (gestos == .siempre) }
        .onChange(of: control.fase) { _, nueva in
            if case let .fallo(codigo, mensaje) = nueva {
                AvisoDeFallas.compartido.avisar(.gpu, codigo: codigo, archivo: "Visor3DView.swift")
                alFallar?(codigo, mensaje)
            }
        }
        .onChange(of: gestos) { _, nuevo in explorando = (nuevo == .siempre) }
        .task(id: TareaCarga(datos: datos.claveCarga, generacion: control.generacion)) {
            control.fijarCapaYCalidad(de: datos)
            let json: String? = await Task.detached(priority: .userInitiated) { [datos] in datos.aJson() }.value
            guard !Task.isCancelled else { return }
            if let json {
                control.cargar(json)
            } else {
                control.fallo("datos", "El recinto no trae mapa.")
            }
        }
        .task(id: control.generacion) {
            // Si la página no contesta, o la escena no arranca, se cae al respaldo en vez de dejar un esqueleto eterno.
            try? await Task.sleep(nanoseconds: 15_000_000_000)
            if control.fase == .cargando, !control.haEnviadoCarga { control.fallo("sin-puente", "La página del visor no respondió.") }
            try? await Task.sleep(nanoseconds: 15_000_000_000)
            if control.fase == .cargando, control.haEnviadoCarga { control.fallo("tiempo", "El visor 3D tardó demasiado en abrir.") }
        }
        .task(id: control.generacion) {
            // «Listo» solo dice que el lienzo existe. La escena tiene que MOSTRAR algo: la página mide el búfer de WebGL y avisa
            // `primerCuadro`; si pasan 20 s con la vista a la vista y no llegó (ni la página dio su propio veredicto), se cae al plano.
            // El tiempo solo corre con la vista visible: una app en segundo plano o una pantalla encima no es un 3D lento.
            var activos = 0
            while activos < 20 {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                if Task.isCancelled { return }
                if control.hayPrimerCuadro { return }
                if case .fallo = control.fase { return }
                guard control.fase == .listo, !control.estaOculto else { continue }
                activos += 1
                if activos == 4 || activos == 12 { control.medirPantalla("a los \(activos) s de listo") }
                // Lo que ve la persona manda: si la captura ya mostró una escena, se acabó la espera.
                if control.capturaConEscena { return }
            }
            if control.fase == .listo, !control.hayPrimerCuadro, !control.capturaConEscena {
                control.caer("sin-primer-cuadro", "El 3D avisó listo pero no mostró nada en 20 s.")
            }
        }
        // Los asientos elegidos cambian a cada toque: se mandan aparte, sin reiniciar la escena.
        .onChange(of: datos.seleccion) { _, ids in control.fijarSeleccion(ids) }
        .onChange(of: piel.oscura) { _, oscura in
            if control.haEnviadoCarga { control.elegirTema(oscura ? .noche : .marfil) }
        }
        .onChange(of: control.haEnviadoCarga) { _, enviada in
            if enviada { control.elegirTema(piel.oscura ? .noche : .marfil) }
        }
    }

    /// Solo la escena: el WebView, la carga, el respaldo y, si la página va dentro de un scroll, el toque que la despierta.
    private var lienzoDelVisor: some View {
        ZStack {
            BtFondoEscena.color
            Visor3DWebView(
                datos: datos,
                control: control,
                capturarGestos: explorando,
                oculto: pausado || escena != .active,
                alEvento: { evento in
                    if case let .asientoTocado(id, _, _, _, _, _, seleccionado) = evento, seleccionado { ultimoAsiento = id }
                    control.recibir(evento)
                    alEvento(evento)
                }
            )
            .id(control.generacion)
            .allowsHitTesting(explorando)
            .accessibilityLabel("Recinto en 3D. Arrastra para girar y pellizca para acercar.")

            if control.esperandoImagen { EsqueletoVisor3D(alSalir: salidaAlPlano) }
            if case let .fallo(codigo, _) = control.fase {
                // Con `alFallar` la pantalla dueña pasa sola al plano: aquí no se deja un respaldo que parpadee antes de irse.
                if alFallar == nil {
                    RespaldoVisor3D(codigo: codigo, alVerPlano: salidaAlPlano, alReintentar: { control.reintentar() })
                }
            }

            if control.escenaALaVista, !explorando {
                // Dentro de una página con scroll: un toque en cualquier parte despierta el 3D (el botón «Explorar en 3D» vive en la barra).
                Color.clear
                    .contentShape(Rectangle())
                    .onTapGesture {
                        if let alTocarEscena { alTocarEscena() } else { explorando = true }
                    }
                    .accessibilityElement()
                    .accessibilityLabel("Explorar el recinto en 3D")
                    .accessibilityAddTraits(.isButton)
            }
        }
    }
}

/// Cuántas vistas web del visor hay vivas. Cada una lleva su contexto WebGL y su proceso: con dos a la vez, en un teléfono justo de memoria el
/// sistema le quita el contexto a la más vieja (la causa más común de un 3D que se queda negro). La ficha suelta el suyo mientras la pantalla
/// completa abre el propio; esto lo deja dicho en el diagnóstico («vistas vivas: n») para verlo en las capturas.
enum VistasVivasVisor3D {
    private static let candado = NSLock()
    private static var vivas = 0

    static func alCrear() {
        candado.lock()
        vivas += 1
        let ahora = vivas
        candado.unlock()
        let nota = "[app] vistas 3D vivas: \(ahora)" + (ahora > 1 ? " (más de una: el sistema puede quitarle el contexto a la más vieja)" : "")
        Task { @MainActor in DiagnosticoVisor3D.compartido.anotar(nota) }
    }

    static func alSoltar() {
        candado.lock()
        vivas = max(0, vivas - 1)
        candado.unlock()
    }

    static var cantidad: Int {
        candado.lock()
        defer { candado.unlock() }
        return vivas
    }
}

/// Para que `.task(id:)` se repita con datos nuevos o con «reintentar», sin comparar un recinto de varios MB.
private struct TareaCarga: Equatable {
    let datos: Int
    let generacion: Int
}

/// Detrás de la escena (que es nocturna en los dos temas): el negro «Noche» del sistema.
private enum BtFondoEscena {
    static let color: Color = BtTemas.noche.canvas
}

// MARK: WKWebView

private struct Visor3DWebView: UIViewRepresentable {
    let datos: DatosVisor3D
    let control: ControlVisor3D
    let capturarGestos: Bool
    let oculto: Bool
    let alEvento: (EventoVisor3D) -> Void

    func makeCoordinator() -> Coordinador { Coordinador(alEvento: alEvento, alFallo: { codigo, mensaje in control.fallo(codigo, mensaje) }) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = .all
        config.suppressesIncrementalRendering = false
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.userContentController.add(ManejadorDebil(context.coordinator), name: PuenteVisor3D.nombreNativo)

        let vista = WKWebView(frame: .zero, configuration: config)
        vista.isOpaque = false
        vista.backgroundColor = .clear
        vista.scrollView.backgroundColor = .clear
        vista.scrollView.isScrollEnabled = false
        vista.scrollView.bounces = false
        vista.scrollView.bouncesZoom = false
        vista.scrollView.contentInsetAdjustmentBehavior = .never
        vista.scrollView.pinchGestureRecognizer?.isEnabled = false
        vista.allowsBackForwardNavigationGestures = false
        vista.allowsLinkPreview = false
        vista.navigationDelegate = context.coordinator
        vista.isInspectable = {
            #if DEBUG
            true
            #else
            false
            #endif
        }()
        vista.accessibilityIgnoresInvertColors = true

        context.coordinator.vista = vista
        control.vista = vista
        VistasVivasVisor3D.alCrear()
        context.coordinator.abrir(vista)
        return vista
    }

    func updateUIView(_ vista: WKWebView, context: Context) {
        context.coordinator.alEvento = alEvento
        vista.isHidden = oculto
        control.estaOculto = oculto
        vista.scrollView.panGestureRecognizer.isEnabled = false
        vista.isUserInteractionEnabled = capturarGestos
    }

    static func dismantleUIView(_ vista: WKWebView, coordinator: Coordinador) {
        VistasVivasVisor3D.alSoltar()
        vista.stopLoading()
        vista.navigationDelegate = nil
        vista.configuration.userContentController.removeScriptMessageHandler(forName: PuenteVisor3D.nombreNativo)
        vista.configuration.userContentController.removeAllContentRuleLists()
        vista.removeFromSuperview()
    }

    /// `WKUserContentController` retiene a su manejador: este envoltorio débil evita que la vista y el coordinador se queden vivos.
    private final class ManejadorDebil: NSObject, WKScriptMessageHandler {
        weak var destino: Coordinador?
        init(_ destino: Coordinador) { self.destino = destino }
        func userContentController(_ controlador: WKUserContentController, didReceive mensaje: WKScriptMessage) {
            destino?.recibir(mensaje)
        }
    }

    final class Coordinador: NSObject, WKNavigationDelegate {
        var alEvento: (EventoVisor3D) -> Void
        let alFallo: (String, String) -> Void
        weak var vista: WKWebView?

        init(alEvento: @escaping (EventoVisor3D) -> Void, alFallo: @escaping (String, String) -> Void) {
            self.alEvento = alEvento
            self.alFallo = alFallo
        }

        /// Regla de contenido: ningún http(s) sale de la página (no tiene por qué pedir nada fuera del bundle).
        private static let reglas = #"[{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}}]"#

        func abrir(_ vista: WKWebView) {
            guard let indice = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: ArchivosVisor3D.carpeta) else {
                alFallo("sin-puente", "Falta el visor en la app (Resources/Visor3D).")
                return
            }
            let carpeta = indice.deletingLastPathComponent()
            WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "visor3d-sin-red", encodedContentRuleList: Self.reglas) { [weak vista] lista, _ in
                DispatchQueue.main.async {
                    guard let vista else { return }
                    if let lista { vista.configuration.userContentController.add(lista) }
                    vista.loadFileURL(indice, allowingReadAccessTo: carpeta)
                }
            }
        }

        func recibir(_ mensaje: WKScriptMessage) {
            guard mensaje.name == PuenteVisor3D.nombreNativo, let texto = mensaje.body as? String, texto.count <= 20_000,
                  let evento = PuenteVisor3D.leerEvento(texto) else { return }
            alEvento(evento)
        }

        // La página no navega a ningún lado: solo se abren sus tres archivos, dentro de su carpeta del bundle.
        func webView(_ webView: WKWebView, decidePolicyFor accion: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = accion.request.url else { return decisionHandler(.cancel) }
            if url.scheme == "about" { return decisionHandler(.allow) }
            decisionHandler(url.isFileURL && ArchivosVisor3D.permite(ruta: url.path) ? .allow : .cancel)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            let marco = webView.bounds.size
            DiagnosticoVisor3D.compartido.anotar("[app] la página cargó; la vista web mide \(Int(marco.width))x\(Int(marco.height)) pt, oculta: \(webView.isHidden)")
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            DiagnosticoVisor3D.compartido.anotar("[app] el proceso de WebKit terminó")
            let mensaje = "El sistema cerró el visor para liberar memoria."
            alFallo("proceso-perdido", mensaje)
            alEvento(.error(codigo: "proceso-perdido", mensaje: mensaje))
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            DiagnosticoVisor3D.compartido.anotar("[app] la navegación falló: \(error.localizedDescription)")
            alFallo("sin-puente", "La página del visor no abrió.")
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            DiagnosticoVisor3D.compartido.anotar("[app] la página no pudo empezar a cargar: \(error.localizedDescription)")
            alFallo("sin-puente", "La página del visor no abrió.")
        }
    }
}

// MARK: Controles nativos

/// La barra de abajo del visor: va DEBAJO de la escena, nunca encima (Adam: los botones flotando sobre el recinto tapaban
/// secciones y asientos). Un solo renglón que se desliza de lado, con todo a 48 pt. Orden: lo que cambia de vista (plano,
/// «Desde tu asiento» o «Vista general»), los asientos de al lado, las capas, restablecer y, si el visor va dentro de una
/// página con scroll, «Listo» para devolverle el dedo a la página.
private struct BarraVisor3D: View {
    @ObservedObject var control: ControlVisor3D
    let colores: BtColores
    let conCapas: Bool
    let alVerPlano: (() -> Void)?
    let explorando: Bool
    let puedeSoltar: Bool
    let alExplorar: () -> Void
    let alSoltar: () -> Void
    let puedeVerDesdeAsiento: Bool
    let alVerDesdeAsiento: () -> Void

    var body: some View {
        Group {
            if explorando { opciones } else { invitacion }
        }
        .padding(.vertical, Esp.s)
        .frame(maxWidth: .infinity)
        .background(colores.surface2)
        .overlay(alignment: .top) { Rectangle().fill(colores.line).frame(height: 1) }
    }

    /// El visor está dormido (va dentro de un scroll): un solo botón, grande, para despertarlo.
    private var invitacion: some View {
        Button(action: alExplorar) {
            PildoraVidrio(titulo: "Explorar en 3D", icono: "ph_arrows_out", colores: colores, activa: true)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Explorar el recinto en 3D")
        .padding(.horizontal, Esp.s + Esp.mini)
        .frame(maxWidth: .infinity, alignment: .center)
    }

    private var opciones: some View {
        let enAsiento = control.modo == .seat
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Esp.s) {
                if let alVerPlano { SegmentadoPlano3D(alVerPlano: alVerPlano) }
                if enAsiento {
                    Button { control.verRecinto() } label: {
                        PildoraVidrio(titulo: "Vista general", icono: "ph_map_trifold", colores: colores, activa: true)
                    }
                    .buttonStyle(.plain)
                    // Los vecinos son LIBRES (los vendidos o apartados se saltan) y los calcula la página, igual que en Android.
                    if let v = control.vecinos, v.asientoId == control.asientoId {
                        BotonRedondoVidrio(icono: "ph_caret_left", descripcion: "Asiento libre anterior", colores: colores, habilitado: v.anterior != nil) {
                            control.irAlVecino(-1)
                        }
                        BotonRedondoVidrio(icono: "ph_caret_right", descripcion: "Asiento libre siguiente", colores: colores, habilitado: v.siguiente != nil) {
                            control.irAlVecino(1)
                        }
                    }
                    BotonRedondoVidrio(icono: "ph_arrow_u_up_left", descripcion: "Mirar atrás", colores: colores) { control.mirarAtras() }
                } else {
                    if puedeVerDesdeAsiento {
                        Button(action: alVerDesdeAsiento) {
                            PildoraVidrio(titulo: "Desde tu asiento", icono: "ph_eye", colores: colores, activa: false)
                        }
                        .buttonStyle(.plain)
                    }
                    if conCapas {
                        ChipCapa(titulo: "Precio", activo: control.capa == .precio) {
                            control.elegirCapa(control.capa == .precio ? .zonas : .precio)
                        }
                        ChipCapa(titulo: "Ocupación", activo: control.capa == .ocupacion) {
                            control.elegirCapa(control.capa == .ocupacion ? .zonas : .ocupacion)
                        }
                    }
                }
                BotonRedondoVidrio(icono: "ph_arrows_clockwise", descripcion: "Restablecer la vista del recinto", colores: colores) { control.recentrar() }
                if puedeSoltar {
                    Button(action: alSoltar) { PildoraVidrio(titulo: "Listo", icono: "ph_check", colores: colores, activa: false) }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Listo, dejar de explorar")
                }
            }
            .padding(.horizontal, Esp.s + Esp.mini)
        }
    }
}

private struct SegmentadoPlano3D: View {
    @Environment(\.piel) private var piel
    let alVerPlano: () -> Void

    var body: some View {
        HStack(spacing: 2) {
            segmento("Plano", activo: false, accion: alVerPlano)
            segmento("3D", activo: true, accion: {})
        }
        .padding(3)
        .background(piel.v4.bg2, in: Capsule())
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Vista del recinto")
    }

    private func segmento(_ titulo: String, activo: Bool, accion: @escaping () -> Void) -> some View {
        // Sin `.disabled(activo)`: deshabilitado atenúa el texto y el segmento elegido se veía apagado.
        Button(action: { if !activo { accion() } }) {
            Text(titulo)
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(activo ? piel.v4.onInk : piel.v4.tx2)
                .padding(.horizontal, Esp.m)
                .frame(minWidth: 56, minHeight: BtTamano.chip)
                .background(activo ? piel.v4.ink : Color.clear, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(activo ? [.isButton, .isSelected] : .isButton)
    }
}

private struct ChipCapa: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let activo: Bool
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            Text(titulo)
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(activo ? piel.v4.onInk : piel.v4.tx)
                .padding(.horizontal, Esp.m)
                .frame(minHeight: BtTamano.chip)
                .background(activo ? piel.v4.ink : piel.v4.bg2, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Capa \(titulo)")
        .accessibilityAddTraits(activo ? [.isButton, .isSelected] : .isButton)
    }
}

private struct PildoraVidrio: View {
    let titulo: String
    let icono: String
    let colores: BtColores
    let activa: Bool

    var body: some View {
        HStack(spacing: Esp.s) {
            IconoBT(icono, tam: BtTamano.iconoFila)
            Text(titulo).font(BtFuente.calloutSemibold)
        }
        .foregroundStyle(activa ? colores.goldText : colores.text1)
        .padding(.horizontal, Esp.m)
        .frame(minHeight: BtTamano.tactilMinimo)
        .background(activa ? colores.goldWash : colores.glass, in: Capsule())
        .overlay(Capsule().strokeBorder(activa ? colores.goldDeep : colores.line, lineWidth: 1))
        .contentShape(Capsule())
    }
}

private struct BotonRedondoVidrio: View {
    let icono: String
    let descripcion: String
    let colores: BtColores
    var habilitado = true
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            IconoBT(icono, tam: BtTamano.iconoAccion)
                .foregroundStyle(colores.text1)
                .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                .background(colores.glass, in: Circle())
                .overlay(Circle().strokeBorder(colores.line, lineWidth: 1))
                .contentShape(Circle())
                .opacity(habilitado ? 1 : 0.38)
        }
        .buttonStyle(.plain)
        .disabled(!habilitado)
        .accessibilityLabel(descripcion)
    }
}

// MARK: Carga y respaldo

/// Mientras abre la escena: un teatro hecho de formas (escenario, tres filas de gradas) que respira.
private struct EsqueletoVisor3D: View {
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    @State private var claro = false
    /// Pasaron unos segundos y sigue armando: se dice y se ofrece el plano (no se deja a la persona esperando sin salida).
    @State private var tarda = false
    /// La salida al plano; `nil`: la pantalla no la ofrece.
    let alSalir: (() -> Void)?

    var body: some View {
        ZStack {
            BtFondoEscena.color
            // La silueta del recinto (escenario, pista y gradas) respira mientras se arma: nunca un rectángulo negro.
            SiluetaDelRecinto(encendido: claro ? 1 : 0.35)
            // Qué está pasando va ARRIBA (con la ficha a medio desplazar el pie queda detrás de la barra de compra); la salida, abajo.
            // La escena es nocturna en los dos temas: el texto va en tonos de Noche.
            VStack(spacing: Esp.s) {
                HStack(spacing: Esp.s) {
                    ProgressView()
                        .controlSize(.small)
                        .tint(BtTemas.noche.gold)
                    Text("Armando el recinto en 3D…")
                        .font(BtFuente.calloutMedium)
                        .foregroundStyle(BtTemas.noche.text2)
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                }
                Spacer(minLength: 0)
                if tarda {
                    Text("Tarda más de lo normal. Mientras, puedes ver el plano.")
                        .font(BtFuente.calloutMedium)
                        .foregroundStyle(BtTemas.noche.text2)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                    if let alSalir {
                        BotonBT(titulo: "Ver el plano", estilo: .secundario, accion: alSalir)
                    }
                }
            }
            .padding(Esp.m)
        }
        .onAppear {
            guard !sinMovimiento else { claro = true; return }
            withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) { claro = true }
        }
        .task {
            try? await Task.sleep(nanoseconds: 8_000_000_000)
            tarda = true
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Cargando el recinto en 3D")
    }
}

/// Si el 3D no abre (sin WebGL, memoria, tiempo): lo dice sin culpar a la persona y deja el plano a un toque.
private struct RespaldoVisor3D: View {
    @Environment(\.piel) private var piel
    let codigo: String
    let alVerPlano: (() -> Void)?
    let alReintentar: () -> Void

    var body: some View {
        let colores = piel.bt
        let sinWebGL = codigo == "sin-webgl"
        VStack(spacing: Esp.m) {
            IconoBT("ph_warning_circle", tam: BtTamano.iconoVacio)
                .foregroundStyle(colores.warn)
            Text("No pudimos abrir el 3D")
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(colores.text1)
                .multilineTextAlignment(.center)
            Text(sinWebGL
                 ? "Este teléfono no puede dibujar el recinto en 3D. El plano funciona igual."
                 : "Algo falló al abrir el recinto en 3D. El plano sigue disponible.")
                .font(BtFuente.calloutMedium)
                .foregroundStyle(colores.text2)
                .multilineTextAlignment(.center)
            if let alVerPlano {
                BotonBT(titulo: "Ver el plano", estilo: .primario, accion: alVerPlano)
                if !sinWebGL { BotonBT(titulo: "Reintentar", estilo: .secundario, accion: alReintentar) }
            } else if !sinWebGL {
                BotonBT(titulo: "Reintentar", estilo: .primario, accion: alReintentar)
            }
        }
        .padding(Esp.l)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(colores.surface2)
        .accessibilityElement(children: .contain)
    }
}
