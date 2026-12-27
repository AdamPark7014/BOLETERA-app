import SwiftUI
import UIKit

/// Dónde cae el espacio libre de la cámara: entre la franja de arriba (función, aforo, estado de la señal) y los
/// controles de abajo. El marco de lectura se centra AHÍ, no en la pantalla entera, para que nunca lo tape nada
/// (capataz, ronda 1, hallazgo 6).
private struct ZonaLibrePuertaClave: PreferenceKey {
    static var defaultValue: Anchor<CGRect>? = nil

    static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) {
        value = value ?? nextValue()
    }
}

/// Pestaña ESCANEAR: cámara a pantalla completa con un marco centrado y una línea que sube y baja, la función y el
/// aforo «dentro» arriba, y abajo —junto al pulgar— Entrada/Salida, linterna, los últimos escaneos y el sonido. El
/// veredicto lo dibuja `VeredictoPuertaView` encima de todo (lo monta la raíz).
///
/// Se adapta a donde se use (capataz R2: PU-01, 03, 05, 06, 14, 15):
///  - teléfono vertical: arriba la función, el aforo y el modo en GRANDE («ENTRADA» verde / «SALIDA» ámbar); abajo,
///    sobre la barra de pestañas, Entrada/Salida, linterna, historial y sonido;
///  - teléfono horizontal: el visor a la izquierda a toda la altura y los controles en una columna a la derecha;
///  - iPad: visor grande centrado a la izquierda y, a la derecha, los controles y la columna «Esta sesión» (que ES el
///    historial: no hay hoja de historial en iPad);
///  - sin cámara: una tarjeta propia (ícono, título, dos líneas y «Ir a Buscar»), sin visor, sin marco y sin la píldora
///    «Apunta al QR».
///
/// Mientras esta pantalla se ve, el teléfono no se apaga (`isIdleTimerDisabled`).
@MainActor
struct PuertaEscanerView: View {
    let modelo: PuertaModelo
    /// Cambia a la pestaña Buscar: la salida cuando la cámara no abre (la raíz lo pasa).
    var irABuscar: (() -> Void)? = nil
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra
    @Environment(\.scenePhase) var fase
    @Environment(\.horizontalSizeClass) var anchoClase
    @Environment(\.verticalSizeClass) var altoClase
    @Environment(\.accessibilityReduceMotion) var reducirMovimiento
    @State var permiso = PermisoCamaraPuerta.actual
    @State var linterna = false
    @State var tieneLinterna = false
    /// VisionKit falló al arrancar: se usa el lector de AVFoundation.
    @State var usarRespaldo = false
    /// Ni siquiera hay cámara (simulador): se explica en pantalla.
    @State var sinCamara = false
    @State var ajustes = AjustesEquipo.compartidos
    /// El zoom de la cámara (1× = sin zoom): botón de saltos y pellizco (P5).
    @State var zoom: CGFloat = 1
    /// Con qué zoom empezó el pellizco que está en curso.
    @State var zoomDeInicio: CGFloat?
    /// Dónde se tocó para enfocar (puntos del visor): se dibuja un anillo un momento.
    @State var puntoDeEnfoque: CGPoint?
    #if DEBUG
    /// Solo en pruebas (`#if DEBUG`). El campo de demostración ARRANCA SIEMPRE OCULTO (PU4-12): el argumento
    /// `-BT_DEMO_PUERTA_CAMPO 1` solo lo deja DISPONIBLE (`demoDisponible`). Para usarlo: pulsación larga (1 s) sobre
    /// `puerta.escaner.ayuda` o, sin cámara (simulador), sobre `puerta.sinCamara`; se escribe en `puerta.demo.campo`, se
    /// manda con `puerta.demo.probar` y se esconde con `puerta.demo.ocultar` (o saliendo de la pestaña: la vista se crea de
    /// nuevo y vuelve a empezar oculta). Así las capturas de Escanear salen sin el campo.
    @State var demoVisible = false
    @State var textoDemo = ""
    #endif

    /// iPad (o ventana ancha): dos paneles.
    private var esIpad: Bool { anchoClase == .regular && altoClase == .regular }
    /// Teléfono acostado: los controles pasan a la derecha.
    private var esApaisado: Bool { altoClase == .compact }

    var body: some View {
        NavigationStack {
            contenido
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(piel.fondo.ignoresSafeArea())
                .toolbar(.hidden, for: .navigationBar)
        }
        // El lector externo (pistola Bluetooth o USB en modo teclado) escucha mientras ninguna hoja tenga el teclado (P2).
        .background(
            LectorExternoPuertaView(activo: lectorExternoActivo) { (lectura: String) -> Void in
                _ = modelo.leidoDeLectorExterno(lectura)
            }
            .frame(width: 1, height: 1)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        )
        .task { await pedirPermisoSiHaceFalta() }
        .task(id: modelo.eventoId) { await conteoPeriodico() }
        .onChange(of: fase) { _, nueva in
            // Al volver de Ajustes se revisa otra vez el permiso.
            if nueva == .active { permiso = PermisoCamaraPuerta.actual }
        }
        .onChange(of: linterna) { _, nueva in
            LinternaPuerta.poner(nueva)
        }
        .onAppear {
            UIApplication.shared.isIdleTimerDisabled = true
            tieneLinterna = LinternaPuerta.disponible
        }
        .onDisappear {
            UIApplication.shared.isIdleTimerDisabled = false
            linterna = false
            LinternaPuerta.poner(false)
            zoom = 1
            ControlCamaraPuerta.ponerZoom(1)
        }
    }

    /// El lector externo escucha solo con función elegida y sin ninguna hoja abierta (el campo de texto de «Código a mano» tiene
    /// que quedarse con el teclado).
    private var lectorExternoActivo: Bool {
        modelo.eventoId != nil && !modelo.mostrandoCodigo && !modelo.mostrandoPuertas
            && !modelo.confirmandoCambioFuncion && !modelo.mostrandoHistorial
    }

    // MARK: Estados

    @ViewBuilder private var contenido: some View {
        if modelo.eventoId == nil {
            elegirFuncion
        } else {
            switch permiso {
            case .noDeterminado:
                EstadoCargandoPuertaView(texto: "Pidiendo permiso de la cámara…")
            case .negado:
                SinPermisoCamaraPuertaView(modelo: modelo, irABuscar: irABuscar)
            case .permitido:
                // PU8: el visor no se reacomoda con el teclado. Los dos atoros de la corrida 1187203 (iPhone vertical y
                // horizontal) empezaron en un evento del teclado sobre esta pantalla (campo de demostración); el único campo
                // de Escanear es ese (solo DEBUG), así que en producción esto no cambia nada. El campo sigue tomando foco.
                pantallaCamara
                    .ignoresSafeArea(.keyboard, edges: .bottom)
            }
        }
    }

    private var elegirFuncion: some View {
        VStack(spacing: 0) {
            V4PuertaTitulo(titulo: "Puerta")
                .padding(.top, esApaisado ? Esp.l : Esp.s)
            ScrollView {
                ListaFuncionesPuertaView(modelo: modelo)
            }
        }
        .columnaPuerta()
    }

    // MARK: Cámara

    private enum Disposicion { case vertical, apaisado, ipad }

    @ViewBuilder private var pantallaCamara: some View {
        if esIpad {
            GeometryReader { (geo: GeometryProxy) in
                if geo.size.height > geo.size.width {
                    // iPad de pie (PU3-12): el visor arriba, a todo el ancho, y «Esta sesión» debajo; no una columna de 41 %
                    // con la mitad de la pantalla vacía.
                    VStack(spacing: 0) {
                        lienzo(.ipad)
                            .frame(height: geo.size.height * 0.54)
                            .clipped()
                        PanelLateralPuertaView(modelo: modelo) { controlesIpad }
                    }
                } else {
                    HStack(spacing: 0) {
                        lienzo(.ipad)
                        PanelLateralPuertaView(modelo: modelo) { controlesIpad }
                            .frame(width: MedidasPuerta.columnaIpad)
                    }
                }
            }
        } else if esApaisado {
            lienzo(.apaisado)
        } else {
            lienzo(.vertical)
        }
    }

    private func lienzo(_ disposicionDePantalla: Disposicion) -> some View {
        let enVertical: Bool = disposicionDePantalla == .vertical
        return ZStack {
            if sinCamara {
                piel.fondo.ignoresSafeArea()
            } else {
                Color.black.ignoresSafeArea()
                camara.ignoresSafeArea()
                // Pellizco = zoom y toque = enfocar ahí (P5). Va ENTRE la cámara y los controles: lo que está encima sigue siendo
                // tocable y el hueco libre deja pasar el gesto.
                gestosDeCamara
            }
            disposicion(disposicionDePantalla)
                .backgroundPreferenceValue(ZonaLibrePuertaClave.self) { (ancla: Anchor<CGRect>?) in
                    GeometryReader { (geo: GeometryProxy) in
                        // Sin cámara no hay visor ni marco: lo que se ve es la tarjeta de error.
                        if let ancla = ancla, !sinCamara {
                            MarcoLecturaPuerta(
                                zona: geo[ancla], total: geo.size, color: colorMarco, quieto: reducirMovimiento,
                                maximo: disposicionDePantalla == .ipad ? MedidasPuerta.visorIpad : MedidasEquipo.escanerMax
                            )
                        }
                    }
                }
            #if DEBUG
            .overlay(alignment: disposicionDePantalla == .apaisado ? Alignment.bottomLeading : Alignment.bottom) {
                // Siempre abajo, en el hueco libre: arriba se encimaba con el título del modo, con la cuenta de «dentro» y con
                // el mensaje de la cámara. De pie queda sobre los controles; acostado, al pie de la columna del visor.
                if demoVisible && !sinCamara {
                    campoDemo
                        .frame(maxWidth: disposicionDePantalla == .apaisado ? 440 : 520)
                        .padding(.bottom, enVertical ? 100 : 24)
                        .padding(.horizontal, Esp.margen)
                }
            }
            #endif
        }
        // Sin cámara no hay imagen debajo: las píldoras y botones se dibujan con la piel de la pantalla (claro o oscuro), no como vidrio
        // oscuro sobre el fondo claro, y no hay velo gris encima.
        .environment(\.puertaSobreImagen, !sinCamara)
    }

    @ViewBuilder private func disposicion(_ d: Disposicion) -> some View {
        switch d {
        case .apaisado:
            if sinCamara || Adaptable.esLetraGrande(tamanoDeLetra) {
                // Sin cámara o con letra grande: el visor (o la tarjeta) a la izquierda y todo lo demás en una columna que se desplaza.
                HStack(spacing: 0) {
                    centro
                    columnaApaisada
                }
            } else {
                apaisadoSobreCamara
            }
        case .vertical:
            VStack(spacing: 0) {
                cabecera(compacta: false, conChip: true)
                centro
                // Con la cámara caída no hay nada que escanear: Entrada/Salida no van debajo de la tarjeta (PU3-02); el pie
                // fijo de la tarjeta es «Ir a Buscar».
                if !sinCamara {
                    controlesInferiores
                } else {
                    controlesSinCamara
                }
            }
        case .ipad:
            VStack(spacing: 0) {
                // El selector del panel ya dice el modo: la banda grande sobra (PU3-11).
                cabecera(compacta: false, conBanda: false)
                centro
            }
        }
    }

    /// El visor con su texto de ayuda, o —sin cámara— la tarjeta de error.
    @ViewBuilder private var centro: some View {
        if sinCamara {
            zonaSinCamara
        } else {
            zonaLibre
        }
    }

    /// La capa de gestos de la cámara: un toque enfoca y expone ahí; un pellizco cambia el zoom.
    private var gestosDeCamara: some View {
        GeometryReader { (geo: GeometryProxy) in
            Color.clear
                .contentShape(Rectangle())
                .overlay {
                    if let punto = puntoDeEnfoque {
                        AnilloDeEnfoquePuerta()
                            .position(x: punto.x, y: punto.y)
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                            .transition(.opacity)
                    }
                }
                .gesture(
                    SpatialTapGesture().onEnded { (toque: SpatialTapGesture.Value) -> Void in
                        enfocar(en: toque.location, tamano: geo.size)
                    }
                )
                .simultaneousGesture(
                    MagnifyGesture()
                        .onChanged { (valor: MagnifyGesture.Value) -> Void in
                            let base: CGFloat = zoomDeInicio ?? zoom
                            if zoomDeInicio == nil { zoomDeInicio = zoom }
                            zoom = ControlCamaraPuerta.ponerZoom(
                                ReglasCamaraPuerta.zoomPorPellizco(
                                    base: base, escala: CGFloat(valor.magnification), minimo: 1,
                                    maximo: ControlCamaraPuerta.zoomMaximo
                                )
                            )
                        }
                        .onEnded { (_: MagnifyGesture.Value) -> Void in
                            zoomDeInicio = nil
                        }
                )
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }

    private func enfocar(en lugar: CGPoint, tamano: CGSize) {
        let punto: CGPoint = ReglasCamaraPuerta.puntoDeEnfoque(
            x: lugar.x, y: lugar.y, ancho: tamano.width, alto: tamano.height, orientacion: ControlCamaraPuerta.orientacion
        )
        ControlCamaraPuerta.enfocar(en: punto)
        withAnimation(.easeOut(duration: 0.15)) { puntoDeEnfoque = lugar }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 900_000_000)
            withAnimation(.easeOut(duration: 0.3)) { puntoDeEnfoque = nil }
        }
    }

    @ViewBuilder private var camara: some View {
        let activa = !modelo.validando && !modelo.confirmandoCambioFuncion && !modelo.mostrandoHistorial
            && !modelo.mostrandoPuertas && !modelo.mostrandoCodigo
        if !usarRespaldo && SoportePuertaCamara.visionKitDisponible {
            CamaraVisionKit(
                habilitado: activa,
                alLeer: { (texto: String) -> Bool in modelo.leido(texto) },
                alFallar: { usarRespaldo = true }
            )
        } else {
            CamaraAV(
                habilitado: activa,
                alLeer: { (texto: String) -> Bool in modelo.leido(texto) },
                alFallar: { sinCamara = true }
            )
        }
    }

    private var colorMarco: Color {
        // El marco lleva el mismo tono que el veredicto (y el destello): un pase sin poder comprobar el código va ámbar.
        guard let veredicto = modelo.veredicto else { return V4Oro.c300 }
        switch veredicto.tono {
        case .verde: return ColoresPuerta.marcoPase
        case .rojo: return ColoresPuerta.marcoRechazo
        case .ambar: return ColoresPuerta.marcoAviso
        }
    }

    // MARK: Encima de la cámara

    /// Arriba: la función y cuántos hay dentro; debajo, el MODO en grande («ENTRADA» / «SALIDA») y, solo si hace falta, la
    /// banda de la señal. Con letra grande la función y el aforo se apilan (PU-03).
    /// Sistema v4: la función y el aforo «dentro» en una fila y, debajo, «mi puerta». El modo (Entrada/Salida) ya lo dice el selector de
    /// abajo, así que la banda grande de antes no se dibuja (`conBanda` se conserva por compatibilidad con quien llama).
    private func cabecera(compacta: Bool, conBanda: Bool = true, conChip: Bool = false) -> some View {
        VStack(spacing: 0) {
            Group {
                if Adaptable.esLetraGrande(tamanoDeLetra) {
                    VStack(spacing: Esp.s) {
                        BarraFuncionPuerta(modelo: modelo, sobreCamara: true).pielSobreCamara()
                        contadorDentro(expandido: true)
                    }
                } else {
                    HStack(spacing: Esp.s) {
                        BarraFuncionPuerta(modelo: modelo, sobreCamara: true).pielSobreCamara()
                        contadorDentro(expandido: false)
                    }
                }
            }
            .padding(.horizontal, Esp.margen)
            .padding(.vertical, Esp.s)
            if conChip {
                ChipMiPuertaView(modelo: modelo)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, Esp.margen)
                    .padding(.bottom, Esp.s)
            }
            senalDelEquipo
        }
        // PU7-10: sin cámara la cabecera acota su letra al tope de las barras (1.35×): con letra máxima se comía la mitad de la
        // pantalla y la tarjeta «No se pudo abrir la cámara» enseñaba dos renglones. Con cámara no cambia nada.
        .dynamicTypeSize(...EscanerSinCamaraR9.topeDeLetraDeLaCabecera(sinCamara: sinCamara))
        .background {
            // El velo oscuro ayuda a leer sobre la imagen de la cámara; sin cámara el fondo ya es el de la pantalla y el velo la ensucia.
            if !sinCamara {
                LinearGradient(
                    colors: [Color.black.opacity(0.8), Color.black.opacity(0)],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .ignoresSafeArea(edges: .top)
            }
        }
    }

    /// Sin señal, el chip dice lo mismo que diría la banda («Sin señal · 3 por enviar»): se enseña una sola vez. Con señal
    /// la banda trae el botón de sincronizar y el avance de la lista.
    @ViewBuilder private var senalDelEquipo: some View {
        if !modelo.hayRed, let chip = modelo.chip {
            ChipSenalPuertaView(chip: chip)
                .padding(.horizontal, Esp.margen)
                .padding(.bottom, Esp.s)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            // El aviso de las claves («La lista para trabajar sin señal…») se dice aquí y solo aquí (PU6-07).
            BandaSinRedPuertaView(modelo: modelo, conAvisoDeClaves: true)
        }
    }

    /// «—» mientras no hay dato; nunca un «0» inventado (PU-07).
    private var textoDentro: String { ReglasPuerta.textoDeCifra(modelo.dentro) }

    /// La pastilla verde «148 dentro» del sistema v4 (letra negra sobre el verde del PASE): la cifra arriba y la palabra debajo. Con la
    /// columna ancha (teléfono acostado, letra grande) va en un solo renglón.
    private func contadorDentro(expandido: Bool) -> some View {
        let verde: V4Colores = V4Paleta.noche
        return Group {
            if expandido {
                HStack(spacing: Esp.s) {
                    cifraDeDentro
                    Text("dentro")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(verde.txInv)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, V4Espacio.s4)
            } else {
                VStack(spacing: 0) {
                    cifraDeDentro
                    Text("dentro")
                        .font(Font.custom(V4Fuente.medium, size: 13, relativeTo: .footnote))
                        .foregroundStyle(verde.txInv)
                }
                .padding(.horizontal, V4Espacio.s4)
            }
        }
        .frame(maxWidth: expandido ? CGFloat.infinity : nil, minHeight: 56, alignment: .leading)
        .background(Capsule(style: .continuous).fill(BtVeredicto.pase.fondo))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("puerta.escaner.dentro")
    }

    private var cifraDeDentro: some View {
        Text(textoDentro)
            .font(Font.custom(V4Fuente.anchoBold, size: 26, relativeTo: .title2))
            .foregroundStyle(V4Paleta.noche.txInv)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
    }

    /// El espacio libre: aquí se centra el marco. Dentro lleva «Validando…» arriba y el texto de ayuda abajo.
    private var zonaLibre: some View {
        VStack(spacing: Esp.s) {
            if modelo.validando {
                validando
            }
            Spacer(minLength: 0)
            textoAyuda
        }
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.s)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .anchorPreference(key: ZonaLibrePuertaClave.self, value: .bounds) { (ancla: Anchor<CGRect>) -> Anchor<CGRect>? in
            ancla
        }
    }

    /// Sobre un fondo oscuro propio: se lee aunque la cámara vea ruido (capataz, hallazgo 30).
    private var textoAyuda: some View {
        Text(modelo.modo == .entrada ? "Apunta al QR del boleto" : "Apunta al QR para registrar la salida")
            .font(Font.custom(V4Fuente.regular, size: 20, relativeTo: .title3))
            .foregroundStyle(V4Paleta.noche.tx)
            .multilineTextAlignment(.center)
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s)
            .background(Color.black.opacity(0.45), in: Capsule(style: .continuous))
            .padding(.horizontal, Esp.l)
            .accessibilityIdentifier("puerta.escaner.ayuda")
            #if DEBUG
            .onLongPressGesture { alternarDemo() }
            #endif
    }

    // MARK: Sin cámara

    /// Sin cámara el espacio del visor lo ocupa una tarjeta con la salida (Buscar): no hay marco, línea de lectura ni
    /// píldora de ayuda (PU-03/05/06).
    private var zonaSinCamara: some View {
        VStack(spacing: Esp.s) {
            if modelo.validando {
                validando
            }
            // La tarjeta se desplaza si no cabe (letra grande); «Ir a Buscar» queda FUERA del desplazamiento, siempre a la
            // vista y tocable (PU3-02).
            // Con el aviso «Entrada marcada · Deshacer» arriba sobra menos altura y la segunda frase quedaba cortada por el borde
            // (capturas iPhone, ronda 1): se prueban tres versiones, de la completa a la mínima, y se queda la primera que cabe
            // ENTERA. Con letra grande no se ponen ícono ni segunda frase (PU3-02).
            let completa: Bool = !Adaptable.esLetraGrande(tamanoDeLetra)
            ViewThatFits(in: .vertical) {
                tarjetaSinCamara(conIcono: completa, segundaFrase: completa).frame(maxHeight: .infinity)
                tarjetaSinCamara(conIcono: false, segundaFrase: completa).frame(maxHeight: .infinity)
                tarjetaSinCamara(conIcono: false, segundaFrase: false).frame(maxHeight: .infinity)
                // Si no cabe, se desplaza y lo dice: indicador visible y un desvanecido abajo (el mismo de las hojas con scroll)
                // para que no parezca cortada a media frase. El aire de abajo deja leer lo último sin que lo tape el degradado.
                ScrollView { tarjetaSinCamara(conIcono: false, segundaFrase: false).padding(.bottom, Esp.l) }
                    .scrollBounceBehavior(.basedOnSize)
                    .scrollIndicators(.visible)
                    .overlay(alignment: .bottom) {
                        LinearGradient(
                            colors: [piel.fondo.opacity(0), piel.fondo],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                        .frame(height: 32)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                    }
            }
            #if DEBUG
            if demoVisible {
                campoDemo.frame(maxWidth: 520)
            }
            #endif
            // Con letra grande y el aviso de «Deshacer» a la vista no caben los dos: por esos segundos queda la pestaña Buscar.
            let hayDeshacer: Bool = modelo.entradaDeshacible != nil || modelo.avisoDeshacer != nil
            if let irABuscar = irABuscar, completa || !hayDeshacer {
                V4Boton(titulo: "Ir a Buscar", glifo: "magnifying-glass", estilo: .principal) {
                    irABuscar()
                }
                .frame(maxWidth: 520)
                .accessibilityIdentifier("puerta.sinCamara.irABuscar")
            }
        }
        .padding(.horizontal, Esp.margen)
        .padding(.vertical, Esp.s)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func tarjetaSinCamara(conIcono: Bool = true, segundaFrase: Bool = true) -> some View {
        SinCamaraPuertaView(conIcono: conIcono, segundaFrase: segundaFrase)
            #if DEBUG
            // El campo de demostración sale con una pulsación larga sobre la tarjeta (en el simulador no hay cámara).
            .onLongPressGesture { alternarDemo() }
            #endif
    }

    private var validando: some View {
        let tinta: Color = sinCamara ? piel.v4.tx : V4Paleta.noche.tx
        return HStack(spacing: 10) {
            ProgressView().tint(tinta)
            Text("Validando…")
                .font(V4Rol.fuerte.font)
                .foregroundStyle(tinta)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .v4PuertaVidrio(Capsule(style: .continuous))
        .accessibilityElement(children: .combine)
    }

    // MARK: Controles junto al pulgar

    /// Entrada/Salida, linterna, últimos escaneos y sonido: lo que se toca con el pulgar, abajo. Con letra muy grande
    /// el selector se queda solo en su renglón y los botones pasan debajo.
    private var controlesInferiores: some View {
        VStack(spacing: Esp.m) {
            BarraDeshacerPuertaView(modelo: modelo)
            // Sistema v4: el selector de modo y, debajo, una sola fila de botones redondos (linterna, zoom, código, historial, sonido).
            SelectorModoPuerta(modelo: modelo, sobreCamara: true)
                .pielSobreCamara()
                .frame(maxWidth: 380)
            filaDeBotonesRedondos
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.s)
        .background(
            LinearGradient(
                colors: [Color.black.opacity(0), Color.black.opacity(0.8)],
                startPoint: .top,
                endPoint: .bottom
            )
        )
    }

    /// Sin cámara en el teléfono vertical: Historial y Sonido siguen a la mano, debajo del selector de modo (que solo se ve en la
    /// versión de pruebas). Sin ellos, con la cámara caída el portero perdía los últimos escaneos de la sesión. La linterna no va:
    /// sin cámara no sirve (`ControlesDeEscanerPuerta`). Los identificadores y la hoja son los mismos de siempre.
    private var controlesSinCamara: some View {
        VStack(spacing: 0) {
            BarraDeshacerPuertaView(modelo: modelo)
                .padding(.horizontal, Esp.margen)
            selectorSinCamara
            filaDeBotonesRedondos
                .padding(.horizontal, Esp.margen)
                .padding(.vertical, Esp.s)
        }
    }

    /// PU6-12: sin cámara (simulador) el selector Entrada/Salida se queda a la mano en iPhone vertical y con letra grande, SOLO
    /// en la versión de pruebas con el campo de demostración disponible: así se captura cada veredicto de Salida sin cámara. En
    /// una versión de tienda, sin cámara no hay nada que escanear y no se muestra.
    @ViewBuilder private var selectorSinCamara: some View {
        #if DEBUG
        if demoDisponible {
            SelectorModoPuerta(modelo: modelo, sobreCamara: true).pielSobreCamara()
                .padding(.horizontal, Esp.margen)
                .padding(.vertical, Esp.s)
        }
        #else
        EmptyView()
        #endif
    }

    /// Teléfono acostado con la cámara en marcha (diseño 95): la cámara llena la pantalla y los controles flotan encima. Arriba, la
    /// función y «148 dentro»; a la izquierda, «Mi puerta» y los avisos, y abajo Entrada/Salida; a la derecha, la columna de botones
    /// redondos (linterna, zoom, código, historial, sonido). El marco de lectura se centra en el hueco que queda entre unos y otros.
    private var apaisadoSobreCamara: some View {
        let anchoIzquierda: CGFloat = 230
        let anchoDerecha: CGFloat = 56
        return ZStack {
            centro
                .padding(.top, 64)
                .padding(.leading, anchoIzquierda + Esp.s)
                .padding(.trailing, anchoDerecha + Esp.s * 2)
            VStack(spacing: Esp.s) {
                HStack(alignment: .top, spacing: Esp.s) {
                    BarraFuncionPuerta(modelo: modelo, sobreCamara: true).pielSobreCamara()
                    contadorDentro(expandido: false)
                }
                .padding(.trailing, anchoDerecha + Esp.s)
                VStack(alignment: .leading, spacing: Esp.s) {
                    ScrollView {
                        VStack(alignment: .leading, spacing: Esp.s) {
                            ChipMiPuertaView(modelo: modelo)
                            senalDelEquipo
                            BarraDeshacerPuertaView(modelo: modelo)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .scrollBounceBehavior(.basedOnSize)
                    .scrollIndicators(.hidden)
                    SelectorModoPuerta(modelo: modelo, sobreCamara: true).pielSobreCamara()
                }
                .frame(width: anchoIzquierda)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            }
            .padding(Esp.s)
            HStack(spacing: 0) {
                Spacer(minLength: 0)
                VStack(spacing: Esp.s) {
                    ForEach(botonesDeLaFila, id: \.self) { (boton: BotonDeFila) in
                        botonDeLaFila(boton)
                    }
                }
            }
            .padding(.trailing, Esp.s)
        }
    }

    /// Teléfono acostado: TODO lo que no es el visor va en una columna a la derecha (PU-05): la función, el aforo, el
    /// modo en grande, la señal, Entrada/Salida y la botonera. Se desplaza si la letra es muy grande.
    private var columnaApaisada: some View {
        ScrollView {
            VStack(spacing: Esp.s) {
                BarraFuncionPuerta(modelo: modelo, sobreCamara: true).pielSobreCamara()
                contadorDentro(expandido: true)
                senalDelEquipo
                BarraDeshacerPuertaView(modelo: modelo)
                ayudasDeEscaneo
                // El selector ya dice el modo, en su color: la banda grande sobra en esta columna (PU3-11).
                SelectorModoPuerta(modelo: modelo, sobreCamara: true).pielSobreCamara()
                HStack(spacing: Esp.m - 4) { botonesRapidos }
            }
            // PU3-12: nada pegado al borde de arriba ni de abajo (mínimo 16 pt) con el teléfono acostado.
            .padding(.horizontal, Esp.m - 4)
            .padding(.vertical, Esp.m)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollIndicators(.hidden)
        .frame(width: MedidasPuerta.columnaLateral)
        .frame(maxHeight: .infinity)
        .background(sinCamara ? Color.clear : Color.black.opacity(0.6))
    }

    /// iPad: el selector de modo y la botonera, arriba de la columna «Esta sesión» (PU-15).
    private var controlesIpad: some View {
        VStack(spacing: Esp.s) {
            BarraDeshacerPuertaView(modelo: modelo)
            ayudasDeEscaneo
            if sonidoJuntoAlModo {
                HStack(spacing: Esp.s) {
                    SelectorModoPuerta(modelo: modelo, sobreCamara: true).pielSobreCamara()
                    botonRapido(.sonido).fixedSize()
                }
            } else {
                SelectorModoPuerta(modelo: modelo, sobreCamara: true).pielSobreCamara()
                HStack(spacing: Esp.m) { botonesRapidos }
            }
        }
    }

    /// Si el único botón rápido es el sonido, va junto a «Entrada / Salida»: solo, dejaba un renglón casi vacío.
    private var sonidoJuntoAlModo: Bool {
        !Adaptable.esLetraGrande(tamanoDeLetra)
            && ControlesDeEscanerPuerta.botones(hayCamara: !sinCamara, tieneLinterna: tieneLinterna, esIpad: esIpad) == [.sonido]
    }

    /// «Mi puerta», el zoom y «Código»: las ayudas de la puerta v2, en un renglón (o apiladas si la letra es muy grande).
    private var ayudasDeEscaneo: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Esp.s) { botonesDeAyuda }
            VStack(spacing: Esp.s) { botonesDeAyuda }
        }
    }

    @ViewBuilder private var botonesDeAyuda: some View {
        ChipMiPuertaView(modelo: modelo)
        if !sinCamara {
            BotonPildoraPuerta(
                icono: "plus.magnifyingglass",
                rotulo: ReglasCamaraPuerta.etiquetaDeZoom(zoom),
                etiqueta: "Zoom de la cámara, ahora \(ReglasCamaraPuerta.etiquetaDeZoom(zoom)). Toca para acercar",
                activo: zoom > 1.05,
                identificador: "puerta.zoom",
                glifo: "magnifying-glass",
                accion: { siguienteZoom() }
            )
        }
        BotonPildoraPuerta(
            icono: "keyboard",
            rotulo: "Código",
            etiqueta: "Escribir el código del boleto a mano",
            soloIcono: altoClase == .compact,
            identificador: "puerta.codigo.abrir",
            glifo: "keyboard",
            accion: { modelo.mostrandoCodigo = true }
        )
    }

    private func siguienteZoom() {
        zoom = ControlCamaraPuerta.ponerZoom(
            ReglasCamaraPuerta.siguienteZoom(actual: zoom, maximo: ControlCamaraPuerta.zoomMaximo)
        )
    }

    // MARK: Fila de botones redondos (sistema v4)

    private enum BotonDeFila: Hashable {
        case linterna
        case zoom
        case codigo
        case historial
        case sonido
    }

    /// Los botones de la fila, en el orden de la maqueta: linterna, zoom, código, historial y sonido. Lo que decide si cada uno existe
    /// sigue siendo `ControlesDeEscanerPuerta` (sin cámara no hay linterna ni zoom; en iPad el historial es la columna «Esta sesión»).
    private var botonesDeLaFila: [BotonDeFila] {
        let rapidos: [BotonRapidoPuerta] = ControlesDeEscanerPuerta.botones(
            hayCamara: !sinCamara, tieneLinterna: tieneLinterna, esIpad: esIpad
        )
        var fila: [BotonDeFila] = []
        if rapidos.contains(.linterna) { fila.append(.linterna) }
        if !sinCamara { fila.append(.zoom) }
        fila.append(.codigo)
        if rapidos.contains(.historial) { fila.append(.historial) }
        if rapidos.contains(.sonido) { fila.append(.sonido) }
        return fila
    }

    private var filaDeBotonesRedondos: some View {
        HStack(spacing: 0) {
            ForEach(botonesDeLaFila, id: \.self) { (boton: BotonDeFila) in
                botonDeLaFila(boton)
                    .frame(maxWidth: .infinity)
            }
        }
        .frame(maxWidth: 420)
    }

    @ViewBuilder private func botonDeLaFila(_ boton: BotonDeFila) -> some View {
        switch boton {
        case .linterna:
            botonRapido(.linterna)
        case .historial:
            botonRapido(.historial)
        case .sonido:
            botonRapido(.sonido)
        case .zoom:
            V4PuertaBotonRedondo(
                etiqueta: "Zoom de la cámara, ahora \(ReglasCamaraPuerta.etiquetaDeZoom(zoom)). Toca para acercar",
                activo: zoom > 1.05,
                identificador: "puerta.zoom",
                accion: { siguienteZoom() },
                cuerpo: { V4PuertaTextoRedondo(texto: ReglasCamaraPuerta.etiquetaDeZoom(zoom)) }
            )
        case .codigo:
            V4PuertaBotonRedondo(
                etiqueta: "Escribir el código del boleto a mano",
                identificador: "puerta.codigo.abrir",
                accion: { modelo.mostrandoCodigo = true },
                cuerpo: { V4Glifo("keyboard", .regular, tam: 26) }
            )
        }
    }

    /// Linterna, historial y sonido: los que decide `ControlesDeEscanerPuerta` (sin cámara, solo historial y sonido).
    @ViewBuilder private var botonesRapidos: some View {
        ForEach(
            ControlesDeEscanerPuerta.botones(hayCamara: !sinCamara, tieneLinterna: tieneLinterna, esIpad: esIpad),
            id: \.self
        ) { (boton: BotonRapidoPuerta) in
            botonRapido(boton)
        }
    }

    @ViewBuilder private func botonRapido(_ boton: BotonRapidoPuerta) -> some View {
        switch boton {
        case .linterna:
            V4PuertaBotonRedondo(
                etiqueta: linterna ? "Apagar linterna" : "Encender linterna",
                activo: linterna,
                identificador: "puerta.linterna",
                accion: { linterna.toggle() },
                cuerpo: { V4Glifo("flashlight", linterna ? .relleno : .regular, tam: 26) }
            )
        case .historial:
            // En iPad el historial ES la columna «Esta sesión»: no hay botón ni hoja que lo repita (PU-14).
            V4PuertaBotonRedondo(
                etiqueta: "Ver los últimos escaneos",
                identificador: "puerta.historial.abrir",
                accion: { modelo.mostrandoHistorial = true },
                cuerpo: { V4Glifo("clock-counter-clockwise", .regular, tam: 26) }
            )
        case .sonido:
            V4PuertaBotonRedondo(
                etiqueta: ajustes.sonido ? "Silenciar los sonidos" : "Activar los sonidos",
                identificador: "puerta.sonido",
                accion: {
                    ajustes.cambiarSonido(!ajustes.sonido)
                    if ajustes.sonido { Retroalimentacion.sonar(.toque) }
                },
                cuerpo: { iconoDeSonido }
            )
        }
    }

    /// El altavoz; silenciado lleva una diagonal encima.
    private var iconoDeSonido: some View {
        ZStack {
            V4Glifo("speaker-high", .regular, tam: 26)
                .opacity(ajustes.sonido ? 1 : 0.55)
            if !ajustes.sonido {
                Capsule(style: .continuous)
                    .frame(width: 2.5, height: 30)
                    .rotationEffect(.degrees(-45))
            }
        }
    }

    #if DEBUG
    /// El argumento `-BT_DEMO_PUERTA_CAMPO 1` lo deja disponible; sin él, la pulsación larga no hace nada.
    private var demoDisponible: Bool { UserDefaults.standard.bool(forKey: "BT_DEMO_PUERTA_CAMPO") }

    /// Muestra u oculta el campo de demostración (pulsación larga). Sin el argumento no hace nada.
    private func alternarDemo() {
        guard demoDisponible else { return }
        demoVisible.toggle()
    }

    /// SOLO EN LA VERSIÓN DE PRUEBAS (una pulsación larga sobre «Apunta al QR…» lo muestra): cada «demo:xxx» de
    /// `CodigoDemoPuerta` enseña un veredicto sin cámara (pase, entrada, salida, yaentro, rechazo, noboleto, repite,
    /// sinconfirmar, sinred); cualquier otro texto entra por el mismo camino que un QR leído. Un texto con «demo:» NUNCA se
    /// manda al servidor (PU6-04: antes «demo:pasedemo:rechazo» salía como QR real y daba «NO ES UN BOLETO»). En una versión de
    /// tienda este campo no existe.
    private func probarDemo() {
        let texto: String = textoDemo
        // El campo queda limpio: el siguiente código no se pega al anterior.
        textoDemo = ""
        if CodigoDemoPuerta.esDeDemostracion(texto) {
            _ = modelo.leidoDeDemostracion(texto)
        } else if !texto.isEmpty {
            _ = modelo.leido(texto)
        }
    }

    private var campoDemo: some View {
        HStack(spacing: Esp.s) {
            TextField(CodigoDemoPuerta.marcador, text: $textoDemo)
                .font(Tipo.cuerpo)
                .foregroundStyle(Color.white)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled(true)
                .frame(minHeight: Alto.toque)
                .accessibilityIdentifier(PuertaIdentificadores.demoCampo)
            Button {
                probarDemo()
            } label: {
                Text("Probar")
                    .font(Tipo.cuerpoNegrita)
                    .foregroundStyle(Color(hex: 0x052E16))
                    .padding(.horizontal, 14)
                    .frame(minHeight: Alto.toque)
                    .background(ColoresPuerta.escanear, in: RoundedRectangle(cornerRadius: Radio.campo - 4, style: .continuous))
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel("Probar el código de demostración")
            .accessibilityIdentifier(PuertaIdentificadores.demoProbar)
            Button {
                demoVisible = false
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(Color.white)
                    .frame(width: Alto.toque, height: Alto.toque)
                    .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel("Ocultar el campo de demostración")
            .accessibilityIdentifier(PuertaIdentificadores.demoOcultar)
        }
        .padding(.horizontal, Esp.s + 2)
        .background(Color.black.opacity(0.8), in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
    }
    #endif

    // MARK: Tareas

    private func pedirPermisoSiHaceFalta() async {
        if permiso == .noDeterminado {
            permiso = await PermisoCamaraPuerta.pedir()
        }
    }

    /// El aforo «dentro» de la cabecera se refresca cada 15 s mientras la pantalla se ve; con la señal a medias, también
    /// se reintenta mandar lo escaneado sin señal.
    private func conteoPeriodico() async {
        guard modelo.eventoId != nil else { return }
        while !Task.isCancelled {
            await modelo.refrescarEnVivo()
            await modelo.sincronizarSiHaceFalta()
            try? await Task.sleep(nanoseconds: 15_000_000_000)
        }
    }
}

// MARK: Anillo de enfoque

/// El cuadro que aparece un instante donde se tocó para enfocar.
private struct AnilloDeEnfoquePuerta: View {
    var body: some View {
        RoundedRectangle(cornerRadius: 10, style: .continuous)
            .stroke(Color.white, lineWidth: 2)
            .frame(width: 72, height: 72)
            .shadow(color: Color.black.opacity(0.5), radius: 4)
    }
}

// MARK: Panel del iPad

/// El segundo panel del iPad: los controles, las cifras de la sesión y los últimos 20 escaneos, siempre a la vista. ES el
/// historial del iPad (PU-14): por eso allí no hay hoja de historial.
@MainActor
struct PanelLateralPuertaView<Controles: View>: View {
    let modelo: PuertaModelo
    @ViewBuilder var controles: () -> Controles
    @Environment(\.piel) var piel

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            controles()
            VStack(alignment: .leading, spacing: 2) {
                Text("Esta sesión")
                    .font(Tipo.grande)
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                // El total del evento (todas las puertas) está en En vivo; aquí solo lo escaneado en este equipo.
                Text("Lo escaneado en este equipo")
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
            }
            HStack(spacing: Esp.s) {
                cifra(modelo.resumen.escaneos, "Escaneos", piel.oscura ? ColoresPuerta.enVivo : piel.v4.info)
                cifra(modelo.resumen.entradas, "Entradas", ColoresPuerta.letra(.verde, piel))
                cifra(modelo.resumen.salidas, "Salidas", ColoresPuerta.letra(.ambar, piel))
                cifra(modelo.resumen.rechazos, "Rechazos", ColoresPuerta.letra(.rojo, piel))
            }
            // Con «Deshacer» a la vista el alto se acorta: cede la lista, que se desplaza; las cifras no se encogen.
            .layoutPriority(1)
            Text("Últimos escaneos")
                .font(Tipo.subtitulo)
                .foregroundStyle(piel.tinta)
            ScrollView {
                ListaHistorialPuertaView(modelo: modelo)
                    // Aire al pie para que la pista de «hay más» no tape la última fila.
                    .padding(.bottom, hayMasEscaneos ? 40 : 0)
            }
            .scrollIndicators(.visible)
            .overlay(alignment: .bottom) {
                // PU6-09: con más de unas filas la lista se desplaza; un degradado y una flecha al pie lo dicen.
                if hayMasEscaneos {
                    LinearGradient(
                        colors: [piel.superficie.opacity(0), piel.superficie],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                    .frame(height: 40)
                    .overlay(alignment: .bottom) {
                        Image(systemName: "chevron.compact.down")
                            .font(.system(size: 22, weight: .bold))
                            .foregroundStyle(piel.tintaSuave)
                    }
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                }
            }
        }
        .padding(Esp.m)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(piel.superficie.ignoresSafeArea())
        .accessibilityIdentifier("puerta.escaner.panelSesion")
    }

    private var hayMasEscaneos: Bool { modelo.historial.registros.count > 3 }

    private func cifra(_ valor: Int, _ titulo: String, _ color: Color) -> some View {
        VStack(spacing: 2) {
            Text(Formato.entero(valor))
                .font(Tipografia.cifra(24))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text(titulo)
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, Esp.s)
        .background(piel.fondo, in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(titulo): \(valor)")
    }
}

// MARK: Marco de lectura

/// El marco de lectura: la cámara oscurecida alrededor de un cuadrado de esquinas redondeadas, centrado en la zona
/// libre, y una línea que sube y baja para mostrar que está leyendo. Con «reducir movimiento» la línea se queda quieta.
struct MarcoLecturaPuerta: View {
    /// La zona libre, en el mismo espacio de coordenadas que `total`.
    let zona: CGRect
    let total: CGSize
    let color: Color
    let quieto: Bool
    /// Lado máximo del cuadrado: 480 en teléfono; en iPad el visor es más grande (PU-15).
    var maximo: CGFloat = MedidasEquipo.escanerMax

    /// Espacio al fondo de la zona libre para el texto de ayuda: el cuadrado nunca lo tapa.
    static let reservadoAbajo: CGFloat = 56

    /// El cuadrado de lectura: centrado en la zona libre (entre la cabecera y los controles) y nunca más grande que ella.
    static func cuadro(en zona: CGRect, maximo: CGFloat = MedidasEquipo.escanerMax) -> CGRect {
        let disponible = max(0, min(zona.width, zona.height - reservadoAbajo))
        // En un teléfono el marco nunca pasa de 480 (`MedidasEquipo.escanerMax`); en iPad llega a `MedidasPuerta.visorIpad`.
        let lado = min(disponible * 0.82, maximo)
        let x = zona.minX + (zona.width - lado) / 2
        let y = zona.minY + (zona.height - reservadoAbajo - lado) / 2 + 4
        return CGRect(x: x, y: y, width: lado, height: lado)
    }

    var body: some View {
        let c = MarcoLecturaPuerta.cuadro(en: zona, maximo: maximo)
        ZStack(alignment: .topLeading) {
            // Todo lo de fuera del cuadrado, oscurecido (el rectángulo grande cubre también los márgenes seguros).
            Path { (p: inout Path) in
                p.addRect(CGRect(x: -400, y: -400, width: total.width + 800, height: total.height + 800))
                p.addRoundedRect(in: c, cornerSize: CGSize(width: 28, height: 28), style: .continuous)
            }
            .fill(Color.black.opacity(0.5), style: FillStyle(eoFill: true))

            LineaLecturaPuerta(cuadro: c, color: color, quieto: quieto)

            MarcoEsquinasPuerta(radio: 28, largo: max(32, c.width * 0.18))
                .stroke(color, style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
                .frame(width: c.width, height: c.height)
                .offset(x: c.minX, y: c.minY)
        }
        .frame(width: total.width, height: total.height, alignment: .topLeading)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// La línea que sube y baja dentro del cuadrado: un degradado horizontal de 4 pt.
private struct LineaLecturaPuerta: View {
    let cuadro: CGRect
    let color: Color
    let quieto: Bool
    @State private var arriba = false

    var body: some View {
        let fraccion: CGFloat = quieto ? 0.5 : (arriba ? 0.92 : 0.08)
        Capsule()
            .fill(
                LinearGradient(
                    colors: [Color.clear, color.opacity(0.95), Color.clear],
                    startPoint: .leading,
                    endPoint: .trailing
                )
            )
            .frame(width: max(0, cuadro.width - 32), height: 4)
            .offset(x: cuadro.minX + 16, y: cuadro.minY + cuadro.height * fraccion - 2)
            .animation(
                quieto ? nil : Animation.linear(duration: 1.8).repeatForever(autoreverses: true),
                value: arriba
            )
            .onAppear {
                if !quieto { arriba = true }
            }
    }
}

// MARK: Sin permiso de cámara

@MainActor
private struct SinPermisoCamaraPuertaView: View {
    let modelo: PuertaModelo
    var irABuscar: (() -> Void)?
    @Environment(\.piel) var piel

    var body: some View {
        VStack(spacing: 0) {
            CabeceraPuerta(titulo: "Escanear", modelo: modelo)
            Spacer(minLength: 0)
            VStack(spacing: Esp.m - 2) {
                Image(systemName: "camera.fill")
                    .font(.system(size: 64, weight: .semibold))
                    .foregroundStyle(ColoresPuerta.escanear)
                    .accessibilityHidden(true)
                Text("Necesitamos la cámara")
                    .font(Tipo.grande)
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.center)
                Text("Sin la cámara no se pueden leer los boletos. Solo se usa para escanear el QR: no se guarda ninguna foto.")
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
                V4Boton(titulo: "Abrir Ajustes", glifo: "gear", estilo: .principal) {
                    PermisoCamaraPuerta.abrirAjustes()
                }
                if let irABuscar = irABuscar {
                    V4Boton(titulo: "Ir a Buscar", glifo: "magnifying-glass", estilo: .secundario) {
                        irABuscar()
                    }
                    .accessibilityIdentifier("puerta.sinPermiso.irABuscar")
                }
                Text("En Ajustes activa la Cámara para Black Ticket y regresa a la app. Mientras tanto puedes usar la pestaña Buscar.")
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            }
            .padding(.horizontal, Esp.l)
            .frame(maxWidth: 560)
            Spacer(minLength: 0)
        }
    }
}

// MARK: Sin cámara en el equipo

/// La cámara no abre (en uso, sin cámara, falla del lector): una tarjeta propia con la salida al alcance, no texto
/// encimado sobre el visor (PU-03/05/06).
@MainActor
private struct SinCamaraPuertaView: View {
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra
    /// Con el ícono y con la segunda frase («Mientras tanto…»). El que arma la pantalla prueba tres versiones, de la completa a la
    /// mínima, y deja la primera que cabe ENTERA (ver `zonaSinCamara`).
    var conIcono: Bool = true
    var segundaFrase: Bool = true

    var body: some View {
        let c: V4Colores = piel.v4
        let relleno: CGFloat = EscanerSinCamaraR9.relleno(escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra))
        return contenido(conIcono: conIcono, segundaFrase: segundaFrase)
            .padding(relleno)
            .frame(maxWidth: .infinity)
            .background {
                RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
                    .fill(c.card)
                    .overlay(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous).strokeBorder(c.line2, lineWidth: 1))
            }
            .frame(maxWidth: 520)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("puerta.sinCamara")
    }

    private func contenido(conIcono: Bool, segundaFrase: Bool) -> some View {
        let c: V4Colores = piel.v4
        return VStack(spacing: Esp.m) {
            if conIcono {
                Image(systemName: "video.slash.fill")
                    .font(.system(size: 30, weight: .semibold))
                    .foregroundStyle(c.warn)
                    .frame(width: 72, height: 72)
                    .background(Circle().fill(c.warnBg))
                    .accessibilityHidden(true)
            }
            Text("No se pudo abrir la cámara")
                .font(Font.custom(V4Fuente.anchoSemibold, size: 22, relativeTo: .title3))
                // El título crece con el sistema solo hasta el tope de las barras (1.3×): a letra máxima ocupaba media tarjeta.
                .letraAcotada()
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("puerta.sinCamara.titulo")
            VStack(spacing: Esp.mini) {
                Text("Este equipo no tiene cámara disponible o está en uso.")
                // La segunda frase se quita cuando no cabe: el botón «Ir a Buscar» de abajo ya lo dice.
                if segundaFrase {
                    Text("Mientras tanto, deja pasar a mano desde Buscar.")
                }
            }
            .font(V4Rol.cuerpo.font)
            // PU7-10: la frase también acota su letra al tope de las barras: a letra máxima solo se leían dos renglones antes del
            // desvanecido; así caben tres o cuatro.
            .letraAcotada()
            .foregroundStyle(c.tx2)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}
