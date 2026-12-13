import SwiftUI
import UIKit

/// Pestaña ESCANEAR: cámara a pantalla completa, función y modo (Entrada/Salida) arriba, aforo dentro,
/// linterna abajo. El veredicto lo dibuja `VeredictoPuertaView` encima de todo (lo monta la raíz).
///
/// Mientras esta pantalla se ve, el teléfono no se apaga (`isIdleTimerDisabled`).
@MainActor
struct PuertaEscanerView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @Environment(\.scenePhase) var fase
    @State var permiso = PermisoCamaraPuerta.actual
    @State var linterna = false
    @State var tieneLinterna = false
    /// VisionKit falló al arrancar: se usa el lector de AVFoundation.
    @State var usarRespaldo = false
    /// Ni siquiera hay cámara (simulador): se explica en pantalla.
    @State var sinCamara = false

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
            EncabezadoPantalla(titulo: "Puerta", tamano: 32)
                .padding(.horizontal, 16)
                .padding(.top, 8)
            ScrollView {
                ListaFuncionesPuertaView(modelo: modelo)
            }
        }
    }

    // MARK: Cámara

    private var pantallaCamara: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            camara.ignoresSafeArea()
            marco
            VStack(spacing: 0) {
                cabecera
                Spacer(minLength: 0)
                pie
            }
        }
    }

    @ViewBuilder private var camara: some View {
        let activa = !modelo.validando && !modelo.mostrandoFunciones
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
        guard let resultado = modelo.veredicto?.resultado else { return ColoresPuerta.marcoNeutro }
        switch resultado {
        case .pase: return ColoresPuerta.marcoPase
        case .rechazo: return ColoresPuerta.marcoRechazo
        case .aviso: return ColoresPuerta.marcoAviso
        }
    }

    private var marco: some View {
        GeometryReader { geo in
            let lado = min(geo.size.width, geo.size.height) * 0.68
            MarcoEsquinasPuerta()
                .stroke(colorMarco, style: StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round))
                .frame(width: lado, height: lado)
                .position(x: geo.size.width / 2, y: geo.size.height / 2 - geo.size.height * 0.04)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    // MARK: Encima de la cámara

    private var cabecera: some View {
        VStack(spacing: 10) {
            BarraFuncionPuerta(modelo: modelo, sobreCamara: true)
            HStack(spacing: 10) {
                SelectorModoPuerta(modelo: modelo, sobreCamara: true)
                contadorDentro
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 24)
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
        HStack(spacing: 8) {
            Text(textoDentro)
                .font(Tipografia.cifra(30))
                .foregroundStyle(ColoresPuerta.escanear)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text("dentro")
                .font(Tipografia.texto(16))
                .foregroundStyle(piel.tinta)
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 56)
        .background(Color.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private var pie: some View {
        VStack(spacing: 14) {
            if modelo.validando {
                validando
            } else {
                Text(modelo.modo == .entrada ? "Apunta al QR del boleto" : "Apunta al QR para registrar la salida")
                    .font(Tipografia.texto(18, .medium))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .background(Color.black.opacity(0.5), in: Capsule())
            }
            if tieneLinterna {
                botonLinterna
            }
        }
        .padding(.bottom, 24)
        .padding(.horizontal, 24)
    }

    private var validando: some View {
        HStack(spacing: 10) {
            ProgressView().tint(piel.tinta)
            Text("Validando…")
                .font(Tipografia.texto(18, .bold))
                .foregroundStyle(piel.tinta)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .background(Color.black.opacity(0.65), in: Capsule())
        .accessibilityElement(children: .combine)
    }

    private var botonLinterna: some View {
        Button {
            linterna.toggle()
        } label: {
            Image(systemName: linterna ? "flashlight.on.fill" : "flashlight.off.fill")
                .font(.system(size: 26, weight: .semibold))
                .foregroundStyle(linterna ? piel.fondo : piel.tinta)
                .frame(width: 60, height: 60)
                .background(linterna ? ColoresPuerta.buscar : Color.black.opacity(0.6), in: Circle())
                .overlay(Circle().stroke(piel.tinta.opacity(0.8), lineWidth: 2))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(linterna ? "Apagar linterna" : "Encender linterna")
    }

    // MARK: Tareas

    private func pedirPermisoSiHaceFalta() async {
        if permiso == .noDeterminado {
            permiso = await PermisoCamaraPuerta.pedir()
        }
    }

    /// El aforo «dentro» de la cabecera se refresca cada 15 s mientras la pantalla se ve.
    private func conteoPeriodico() async {
        guard modelo.eventoId != nil else { return }
        while !Task.isCancelled {
            await modelo.refrescarEnVivo()
            try? await Task.sleep(nanoseconds: 15_000_000_000)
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
            VStack(spacing: 14) {
                Image(systemName: "camera.fill")
                    .font(.system(size: 64, weight: .semibold))
                    .foregroundStyle(ColoresPuerta.escanear)
                Text("Necesitamos la cámara")
                    .font(Tipografia.texto(24, .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.center)
                Text("Sin la cámara no se pueden leer los boletos. Solo se usa para escanear el QR: no se guarda ninguna foto.")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
                BotonPrincipal(titulo: "Abrir Ajustes", icono: "gearshape.fill", alto: 64, tamano: 19) {
                    PermisoCamaraPuerta.abrirAjustes()
                }
                Text("En Ajustes activa la Cámara para Black Ticket y regresa a la app. Mientras tanto puedes usar la pestaña Buscar.")
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            }
            .padding(.horizontal, 24)
            Spacer(minLength: 0)
        }
    }
}

// MARK: Sin cámara en el equipo

@MainActor
private struct SinCamaraPuertaView: View {
    @Environment(\.piel) var piel

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: "video.slash.fill")
                .font(.system(size: 56, weight: .semibold))
                .foregroundStyle(ColoresPuerta.buscar)
            Text("No se pudo abrir la cámara")
                .font(Tipografia.texto(22, .bold))
                .foregroundStyle(piel.tinta)
            Text("Este equipo no tiene cámara disponible o está en uso. Puedes dejar pasar a mano desde la pestaña Buscar.")
                .font(Tipografia.texto(16))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(piel.fondo)
    }
}
