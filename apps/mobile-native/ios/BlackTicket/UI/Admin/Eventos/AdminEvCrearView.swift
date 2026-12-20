import SwiftUI
import UIKit

// M-EVENTOS (iOS) · Crear evento, pantalla completa. Dos caminos: «Con IA» (una frase, dictada o escrita, y a veces el cartel:
// la IA arma el borrador y la persona solo lo revisa) y «Paso a paso» (cuatro pasos cortos). Los dos terminan igual: el evento se
// crea como BORRADOR (nunca a la venta) y la pantalla final deja armar el arte o abrirlo. Misma lógica y mismos textos que
// Android (`CrearEvento.kt`). Se presenta con `.fullScreenCover`; las hojas que abre heredan la piel.

/// La pantalla «Crear evento».
///  - `alAbrir(id)`: abre el evento recién creado en su pantalla de editar y publicar.
///  - `alCerrar()`: cierra la pantalla (la presenta quien la llama).
///  - `alVerRecintos`: abre «Recintos y mapas» para crear un recinto o su mapa; sin él no aparecen esos botones.
@MainActor
struct AdminEvCrearView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.scenePhase) private var fase
    @Environment(SessionStore.self) private var sesion

    let alAbrir: (String) -> Void
    let alCerrar: () -> Void
    let alVerRecintos: (() -> Void)?

    @State private var modelo: AdminEvCrearModelo = AdminEvCrearModelo()

    init(alAbrir: @escaping (String) -> Void, alCerrar: @escaping () -> Void, alVerRecintos: (() -> Void)? = nil) {
        self.alAbrir = alAbrir
        self.alCerrar = alCerrar
        self.alVerRecintos = alVerRecintos
    }

    /// Lo que autoriza el servidor (`events/ai`): quien administra. Sin rol conocido se deja pasar y el servidor decide.
    private var puedeCrear: Bool {
        let rol: String? = sesion.usuario?.role
        if rol == nil { return true }
        return AdminEvPermisos.puedeAdministrarEventos(rol: rol)
    }

    private func volver() {
        if modelo.atras() { alCerrar() }
    }

    var body: some View {
        let colores: BtColores = piel.bt
        Group {
            if puedeCrear {
                flujo
            } else {
                sinPermiso
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(colores.canvas.ignoresSafeArea())
    }

    private var sinPermiso: some View {
        VStack(spacing: 0) {
            TopBarBT(titulo: "Crear evento", alAtras: { alCerrar() })
            Spacer(minLength: 0)
            AdminSinPermisoView(detalle: "Crear eventos lo hace quien administra la cuenta. Pídele que te dé acceso.")
            Spacer(minLength: 0)
        }
    }

    private var flujo: some View {
        Group {
            switch modelo.ruta {
            case .elegir:
                AdminEvCrearElegir(modelo: modelo, alAtras: { volver() })
            case .ia:
                AdminEvCrearIA(modelo: modelo, alAtras: { volver() })
            case .revisar:
                AdminEvCrearRevision(modelo: modelo, alVerRecintos: alVerRecintos, alAtras: { volver() })
            case .manual:
                AdminEvCrearAMano(modelo: modelo, alVerRecintos: alVerRecintos, alAtras: { volver() })
            case .listo:
                AdminEvCrearListo(modelo: modelo, alAbrir: alAbrir, alCerrar: alCerrar)
            }
        }
        // Los recintos se leen al abrir y otra vez, sin ruido, cada vez que se vuelve a la app (por si se creó uno afuera).
        .task { await modelo.cargarRecintos(api: api, silencioso: false) }
        .onChange(of: fase) { (_: ScenePhase, nueva: ScenePhase) in
            if nueva == .active {
                Task { await modelo.cargarRecintos(api: api, silencioso: true) }
            }
        }
    }
}

// MARK: El marco de cada pantalla

/// Lo que todas las pantallas de crear comparten: título arriba, contenido que se desplaza (centrado y con ancho máximo en
/// pantallas grandes) y, abajo, el pie fijo con el botón. `senalDeSubir` sube cada vez que el contenido debe volver arriba.
struct AdminEvCrearPantalla<Contenido: View, Pie: View>: View {
    @Environment(\.accessibilityReduceMotion) private var reducirMovimiento
    let titulo: String
    let subtitulo: String?
    let senalDeSubir: Int
    let alAtras: () -> Void
    let hayPie: Bool
    let bloqueado: Bool
    let contenido: () -> Contenido
    let pie: () -> Pie

    init(
        titulo: String, subtitulo: String? = nil, senalDeSubir: Int, alAtras: @escaping () -> Void,
        hayPie: Bool = true, bloqueado: Bool = false,
        @ViewBuilder contenido: @escaping () -> Contenido, @ViewBuilder pie: @escaping () -> Pie
    ) {
        self.titulo = titulo
        self.subtitulo = subtitulo
        self.senalDeSubir = senalDeSubir
        self.alAtras = alAtras
        self.hayPie = hayPie
        self.bloqueado = bloqueado
        self.contenido = contenido
        self.pie = pie
    }

    var body: some View {
        VStack(spacing: 0) {
            TopBarBT(titulo: titulo, subtitulo: subtitulo, alAtras: alAtras)
            ScrollViewReader { (proxy: ScrollViewProxy) in
                ScrollView {
                    VStack(alignment: .leading, spacing: Esp.m) {
                        contenido()
                    }
                    .disabled(bloqueado)
                    .padding(.horizontal, Esp.margen)
                    .padding(.top, Esp.m)
                    .padding(.bottom, Esp.xl)
                    .frame(maxWidth: Adaptable.anchoPanel)
                    .frame(maxWidth: .infinity)
                    .id("arriba")
                }
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: senalDeSubir) { (_: Int, _: Int) in
                    if reducirMovimiento {
                        proxy.scrollTo("arriba", anchor: .top)
                    } else {
                        withAnimation(.easeOut(duration: 0.25)) { proxy.scrollTo("arriba", anchor: .top) }
                    }
                }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if hayPie {
                AdminEvPieFijo {
                    VStack(spacing: Esp.s) {
                        pie()
                    }
                    .frame(maxWidth: Adaptable.anchoPanel)
                }
            }
        }
    }
}

extension AdminEvCrearPantalla where Pie == EmptyView {
    /// Una pantalla sin pie fijo (la de elegir el camino).
    init(
        titulo: String, subtitulo: String? = nil, senalDeSubir: Int, alAtras: @escaping () -> Void,
        @ViewBuilder contenido: @escaping () -> Contenido
    ) {
        self.init(
            titulo: titulo, subtitulo: subtitulo, senalDeSubir: senalDeSubir, alAtras: alAtras,
            hayPie: false, bloqueado: false, contenido: contenido, pie: { EmptyView() })
    }
}

// MARK: Dos botones lado a lado

/// «Atrás» y «Seguir» (o dos acciones de la pantalla final): lado a lado; con letra muy grande, uno sobre otro.
struct AdminEvCrearDosBotones<Primero: View, Segundo: View>: View {
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @ViewBuilder var primero: () -> Primero
    @ViewBuilder var segundo: () -> Segundo

    var body: some View {
        let disposicion: AnyLayout = tamanoLetra.isAccessibilitySize
            ? AnyLayout(VStackLayout(spacing: Esp.s))
            : AnyLayout(HStackLayout(spacing: Esp.s))
        disposicion {
            primero()
            segundo()
        }
    }
}
