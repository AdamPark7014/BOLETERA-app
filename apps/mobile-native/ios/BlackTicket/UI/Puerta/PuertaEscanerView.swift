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
/// Se adapta a donde se use:
///  - teléfono vertical: controles abajo;
///  - teléfono horizontal: los controles pasan a una columna a la derecha;
///  - iPad: dos paneles, la cámara a la izquierda y los últimos escaneos a la derecha.
///
/// Mientras esta pantalla se ve, el teléfono no se apaga (`isIdleTimerDisabled`).
@MainActor
struct PuertaEscanerView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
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
    #if DEBUG
    /// Solo en pruebas: `-BT_DEMO_PUERTA_CAMPO 1` deja el campo de demostración visible desde el arranque (las
    /// capturas del simulador no pueden dar la pulsación larga si la barra de pestañas tapa el texto de ayuda).
    @State var demoVisible = UserDefaults.standard.bool(forKey: "BT_DEMO_PUERTA_CAMPO")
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
        }
    }

    // MARK: Estados

    @ViewBuilder private var contenido: some View {
        if modelo.eventoId == nil {
            elegirFuncion
        } else {
            switch permiso {
            case .noDeterminado:
                EstadoCargandoView(texto: "Pidiendo permiso de la cámara…")
            case .negado:
                SinPermisoCamaraPuertaView(modelo: modelo)
            case .permitido:
                pantallaCamara
            }
        }
    }

    private var elegirFuncion: some View {
        VStack(spacing: 0) {
            TopBarBT(titulo: "Puerta")
            ScrollView {
                ListaFuncionesPuertaView(modelo: modelo)
            }
        }
    }

    // MARK: Cámara

    @ViewBuilder private var pantallaCamara: some View {
        if esIpad {
            HStack(spacing: 0) {
                lienzo(lateral: false)
                PanelLateralPuertaView(modelo: modelo)
                    .frame(width: 380)
            }
        } else {
            lienzo(lateral: esApaisado)
        }
    }

    private func lienzo(lateral: Bool) -> some View {
        ZStack {
            Color.black.ignoresSafeArea()
            camara.ignoresSafeArea()
            disposicion(lateral: lateral)
                .backgroundPreferenceValue(ZonaLibrePuertaClave.self) { (ancla: Anchor<CGRect>?) in
                    GeometryReader { (geo: GeometryProxy) in
                        if let ancla = ancla {
                            MarcoLecturaPuerta(
                                zona: geo[ancla], total: geo.size, color: colorMarco, quieto: reducirMovimiento
                            )
                        }
                    }
                }
            #if DEBUG
            .overlay(alignment: .top) {
                // El campo vive arriba, bajo la cabecera: abajo lo tapa la barra de pestañas.
                if demoVisible {
                    campoDemo
                        .frame(maxWidth: 520)
                        .padding(.top, 84)
                        .padding(.horizontal, Esp.margen)
                }
            }
            #endif
        }
    }

    @ViewBuilder private func disposicion(lateral: Bool) -> some View {
        if lateral {
            HStack(spacing: 0) {
                VStack(spacing: 0) {
                    cabecera
                    zonaLibre
                }
                controlesLaterales
            }
        } else {
            VStack(spacing: 0) {
                cabecera
                zonaLibre
                controlesInferiores
            }
        }
    }

    @ViewBuilder private var camara: some View {
        let activa = !modelo.validando && !modelo.confirmandoCambioFuncion && !modelo.mostrandoHistorial
        if sinCamara {
            SinCamaraPuertaView()
        } else if !usarRespaldo && SoportePuertaCamara.visionKitDisponible {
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
        guard let veredicto = modelo.veredicto else { return ColoresPuerta.marcoNeutro }
        switch veredicto.tono {
        case .verde: return ColoresPuerta.marcoPase
        case .rojo: return ColoresPuerta.marcoRechazo
        case .ambar: return ColoresPuerta.marcoAviso
        }
    }

    // MARK: Encima de la cámara

    /// UNA fila arriba: la función y cuántos hay dentro. Debajo, solo si hace falta, la banda de la señal.
    private var cabecera: some View {
        VStack(spacing: 0) {
            HStack(spacing: Esp.s + 2) {
                BarraFuncionPuerta(modelo: modelo, sobreCamara: true)
                contadorDentro
            }
            .padding(.horizontal, Esp.margen)
            .padding(.vertical, Esp.s)
            // Sin señal, el chip dice lo mismo que diría la banda («Sin señal · 3 por enviar»): se enseña una sola vez.
            // Con señal la banda trae el botón de sincronizar y el avance de la lista.
            if !modelo.hayRed, let chip = modelo.chip {
                ChipSenalPuertaView(chip: chip)
                    .padding(.horizontal, Esp.margen)
                    .padding(.bottom, Esp.s)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                BandaSinRedPuertaView(modelo: modelo)
            }
        }
        .background(
            LinearGradient(
                colors: [Color.black.opacity(0.8), Color.black.opacity(0)],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea(edges: .top)
        )
    }

    private var textoDentro: String {
        guard let n = modelo.dentro else { return "—" }
        return Formato.entero(n)
    }

    private var contadorDentro: some View {
        HStack(spacing: Esp.s) {
            Text(textoDentro)
                .font(Tipografia.cifra(28))
                .foregroundStyle(ColoresPuerta.escanear)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text("dentro")
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tinta)
        }
        .padding(.horizontal, 14)
        .frame(minHeight: Alto.campo)
        .background(Color.black.opacity(0.6), in: RoundedRectangle(cornerRadius: Radio.tarjeta - 4, style: .continuous))
        .accessibilityElement(children: .combine)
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
            .font(Tipografia.texto(.subtitulo, .medium))
            .foregroundStyle(piel.tinta)
            .multilineTextAlignment(.center)
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s)
            .background(Color.black.opacity(0.6), in: Capsule())
            .padding(.horizontal, Esp.l)
            #if DEBUG
            .onLongPressGesture { demoVisible.toggle() }
            #endif
    }

    private var validando: some View {
        HStack(spacing: 10) {
            ProgressView().tint(piel.tinta)
            Text("Validando…")
                .font(Tipo.cuerpoNegrita)
                .foregroundStyle(piel.tinta)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .background(Color.black.opacity(0.65), in: Capsule())
        .accessibilityElement(children: .combine)
    }

    // MARK: Controles junto al pulgar

    /// Entrada/Salida, linterna, últimos escaneos y sonido: lo que se toca con el pulgar, abajo. Con letra muy grande
    /// el selector se queda solo en su renglón y los botones pasan debajo.
    private var controlesInferiores: some View {
        VStack(spacing: Esp.s) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Esp.s) {
                    SelectorModoPuerta(modelo: modelo, sobreCamara: true)
                    botonesRapidos
                }
                VStack(spacing: Esp.s) {
                    SelectorModoPuerta(modelo: modelo, sobreCamara: true)
                    HStack(spacing: Esp.m) { botonesRapidos }
                }
            }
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

    /// Teléfono acostado: la misma botonera, en una columna a la derecha.
    private var controlesLaterales: some View {
        VStack(spacing: Esp.m - 4) {
            Spacer(minLength: 0)
            SelectorModoPuerta(modelo: modelo, sobreCamara: true)
            HStack(spacing: Esp.m - 4) { botonesRapidos }
            Spacer(minLength: 0)
        }
        .padding(Esp.m - 4)
        .frame(width: 264)
        .frame(maxHeight: .infinity)
        .background(Color.black.opacity(0.6))
    }

    @ViewBuilder private var botonesRapidos: some View {
        if tieneLinterna {
            BotonCircularPuerta(
                icono: linterna ? "flashlight.on.fill" : "flashlight.off.fill",
                etiqueta: linterna ? "Apagar linterna" : "Encender linterna",
                activo: linterna
            ) {
                linterna.toggle()
            }
        }
        BotonCircularPuerta(icono: "clock.arrow.circlepath", etiqueta: "Ver los últimos escaneos", activo: false) {
            modelo.mostrandoHistorial = true
        }
        BotonCircularPuerta(
            icono: ajustes.sonido ? "speaker.wave.2.fill" : "speaker.slash.fill",
            etiqueta: ajustes.sonido ? "Silenciar los sonidos" : "Activar los sonidos",
            activo: false
        ) {
            ajustes.cambiarSonido(!ajustes.sonido)
            if ajustes.sonido { Retroalimentacion.sonar(.toque) }
        }
    }

    #if DEBUG
    /// SOLO EN LA VERSIÓN DE PRUEBAS (una pulsación larga sobre «Apunta al QR…» lo muestra): «demo:pase»,
    /// «demo:rechazo», «demo:aviso» y «demo:sinred» enseñan cada veredicto sin cámara; cualquier otro texto entra por
    /// el mismo camino que un QR leído. En una versión de tienda este campo no existe.
    private var campoDemo: some View {
        HStack(spacing: Esp.s) {
            TextField("DEBUG · demo:pase / demo:rechazo / código", text: $textoDemo)
                .font(Tipo.cuerpo)
                .foregroundStyle(Color.white)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled(true)
                .frame(minHeight: Alto.toque)
            Button {
                if !modelo.leidoDeDemostracion(textoDemo) { modelo.leido(textoDemo) }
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

// MARK: Botón redondo de la cámara

@MainActor
private struct BotonCircularPuerta: View {
    let icono: String
    let etiqueta: String
    let activo: Bool
    let accion: () -> Void
    @Environment(\.piel) var piel

    var body: some View {
        Button(action: accion) {
            Image(systemName: icono)
                .font(.system(size: 24, weight: .semibold))
                .foregroundStyle(activo ? Color(hex: 0x1A1205) : Color.white)
                .frame(width: Alto.boton, height: Alto.boton)
                .background(activo ? Color(hex: 0xFFD58A) : Color.black.opacity(0.6), in: Circle())
                .overlay(Circle().stroke(Color.white.opacity(0.8), lineWidth: 2))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(etiqueta)
    }
}

// MARK: Panel del iPad

/// El segundo panel del iPad: cifras de la sesión y los últimos 20 escaneos, siempre a la vista.
@MainActor
struct PanelLateralPuertaView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            Text("Esta sesión")
                .font(Tipo.grande)
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            HStack(spacing: Esp.s) {
                cifra(modelo.resumen.escaneos, "Escaneos", ColoresPuerta.enVivo)
                cifra(modelo.resumen.entradas, "Entradas", ColoresPuerta.escanear)
                cifra(modelo.resumen.salidas, "Salidas", ColoresPuerta.buscar)
                cifra(modelo.resumen.rechazos, "Rechazos", ColoresPuerta.marcoRechazo)
            }
            Text("Últimos escaneos")
                .font(Tipo.subtitulo)
                .foregroundStyle(piel.tinta)
            ScrollView {
                ListaHistorialPuertaView(modelo: modelo)
            }
        }
        .padding(Esp.m)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(piel.superficie.ignoresSafeArea())
    }

    private func cifra(_ valor: Int, _ titulo: String, _ color: Color) -> some View {
        VStack(spacing: 2) {
            Text(Formato.entero(valor))
                .font(Tipografia.cifra(24))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text(titulo)
                .font(Tipo.etiqueta)
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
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

    /// Espacio al fondo de la zona libre para el texto de ayuda: el cuadrado nunca lo tapa.
    static let reservadoAbajo: CGFloat = 56

    /// El cuadrado de lectura: centrado en la zona libre (entre la cabecera y los controles) y nunca más grande que ella.
    static func cuadro(en zona: CGRect) -> CGRect {
        let disponible = max(0, min(zona.width, zona.height - reservadoAbajo))
        // En un iPad el marco no se estira a 700 pt: nunca pasa de 480 (`MedidasEquipo.escanerMax`).
        let lado = min(disponible * 0.82, MedidasEquipo.escanerMax)
        let x = zona.minX + (zona.width - lado) / 2
        let y = zona.minY + (zona.height - reservadoAbajo - lado) / 2 + 4
        return CGRect(x: x, y: y, width: lado, height: lado)
    }

    var body: some View {
        let c = MarcoLecturaPuerta.cuadro(en: zona)
        ZStack(alignment: .topLeading) {
            // Todo lo de fuera del cuadrado, oscurecido (el rectángulo grande cubre también los márgenes seguros).
            Path { (p: inout Path) in
                p.addRect(CGRect(x: -400, y: -400, width: total.width + 800, height: total.height + 800))
                p.addRoundedRect(in: c, cornerSize: CGSize(width: 28, height: 28), style: .continuous)
            }
            .fill(Color.black.opacity(0.55), style: FillStyle(eoFill: true))

            LineaLecturaPuerta(cuadro: c, color: color, quieto: quieto)

            MarcoEsquinasPuerta(radio: 28, largo: max(28, c.width * 0.2))
                .stroke(color, style: StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round))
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
                BotonBT(titulo: "Abrir Ajustes", icono: "gearshape.fill") {
                    PermisoCamaraPuerta.abrirAjustes()
                }
                Text("En Ajustes activa la Cámara para Black Ticket y regresa a la app. Mientras tanto puedes usar la pestaña Buscar.")
                    .font(Tipo.secundario)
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

@MainActor
private struct SinCamaraPuertaView: View {
    @Environment(\.piel) var piel

    var body: some View {
        VStack(spacing: Esp.m - 2) {
            Image(systemName: "video.slash.fill")
                .font(.system(size: 56, weight: .semibold))
                .foregroundStyle(ColoresPuerta.buscar)
                .accessibilityHidden(true)
            Text("No se pudo abrir la cámara")
                .font(Tipo.grande)
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
            Text("Este equipo no tiene cámara disponible o está en uso. Puedes dejar pasar a mano desde la pestaña Buscar.")
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .padding(Esp.xl)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(piel.fondo)
    }
}
