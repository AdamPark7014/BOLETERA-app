import SwiftUI
import UIKit

/// Interfaz del comprador: Inicio, Buscar, Boletos y Perfil. Con menos de 600 pt de ancho (iPhone vertical) va una barra
/// de abajo PROPIA y opaca (`CompradorBarraPestanas`); desde 600 pt (iPad, iPhone acostado) las mismas cuatro secciones
/// pasan a un riel a la izquierda con la activa en dorado vivo. Siempre es UN solo `TabView`: al girar el teléfono no se
/// pierde la pestaña abierta ni lo que cada una tenía navegado. `CompradorNavegacion.pestana` sigue siendo la única
/// fuente de verdad.
///
/// La barra del sistema NO se usa (`.toolbar(.hidden, for: .tabBar)` siempre): en iOS 26 es una cápsula de cristal que
/// flota encima del contenido y lo deja ver a través (COMP-05) y tapa la barra de compra (COMP-02). La barra propia ocupa
/// su propio renglón, se esconde con el teclado y en el detalle de un evento (`ocultaBarraInferior()`).
@MainActor
struct CompradorRaizView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoUsuario
    @Environment(\.horizontalSizeClass) private var claseHorizontal
    @Environment(\.scenePhase) private var escena
    @Environment(\.openURL) private var abrirURL
    @Environment(SessionStore.self) private var sesion
    /// Lo inyecta `RootView`: así la hoja de la lista de espera comparte la misma navegación.
    @Environment(CompradorNavegacion.self) private var nav

    /// Una versión que ya no puede operar: la pantalla de actualizar tapa todo y no tiene salida.
    private var versionObligatoria: (mensaje: String, urlTienda: String)? {
        guard case let .obligatoria(mensaje, url) = nav.versionDeApp else { return nil }
        return (mensaje, url)
    }

    private var pestanaElegida: Binding<CompradorPestana> {
        Binding(get: { nav.pestana }, set: { nav.pestana = $0 })
    }

    /// La franja que rodea la barra flotante v4: el fondo v4 en las pestañas ya rediseñadas (Inicio) y el de la piel anterior en
    /// las que siguen en pausa, para que no haya costura entre la pantalla y la barra.
    private var fondoDeBarra: Color? {
        nav.pestana == .inicio ? nil : piel.fondo
    }

    /// El tamaño de letra con el que se dibuja todo el comprador: en iPad, un paso más que el del sistema (letra de
    /// lectura de 13 pt o más, COMP-R5-03); en iPhone, el del sistema.
    private var tamano: DynamicTypeSize {
        CompradorLetraTableta.tamano(tamanoUsuario, esTableta: UIDevice.current.userInterfaceIdiom == .pad)
    }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            let total: MedidasBT = MedidasBT(geo, claseRegular: claseHorizontal == .regular)
            // Con ancho de sobra (tablet, teléfono acostado) el riel flotante del sistema v4; el de siempre queda para la piel anterior.
            let rielV4: Bool = total.usaRiel && piel.v2
            let acostado: Bool = V4RielMedidas.esTelefonoAcostado(alto: total.alto)
            let panel: MedidasBT = rielV4
                ? MedidasBT(
                    ancho: max(0, total.ancho - V4RielMedidas.ocupado(acostado: acostado)), alto: total.alto,
                    claseRegular: total.claseRegular)
                : CompradorMedidas.panel(de: total, tamano: tamano)
            let proximos: Int = CompradorLogica.boletosProximos(nav.carteras, ahora: Date())
            let hayBoletoHoy: Bool = !CompradorLogica.boletosDeHoy(nav.carteras, ahora: Date()).isEmpty
            HStack(spacing: 0) {
                if rielV4 {
                    V4Riel(
                        seleccion: pestanaElegida, proximos: proximos, puntoEnBoletos: hayBoletoHoy,
                        acostado: acostado,
                        alto: total.alto
                            - V4RielMedidas.margenSuperior(acostado: acostado) - V4RielMedidas.margenInferior(acostado: acostado)
                    )
                    .padding(.leading, V4RielMedidas.aire)
                    .padding(.trailing, V4RielMedidas.aire)
                    .padding(.top, V4RielMedidas.margenSuperior(acostado: acostado))
                    .padding(.bottom, V4RielMedidas.margenInferior(acostado: acostado))
                    .frame(maxHeight: .infinity)
                    .background((fondoDeBarra ?? piel.v4.bg).ignoresSafeArea(edges: .vertical))
                } else if total.usaRiel {
                    CompradorRiel(
                        seleccion: pestanaElegida,
                        proximos: proximos,
                        alto: total.alto
                    )
                }
                ContenidoConBarraInferior(conRiel: total.usaRiel) {
                    VStack(spacing: 0) {
                        // «Hay una versión nueva»: una pastilla chica sobre la barra, solo en las pestañas; se cierra y no vuelve
                        // por esa versión.
                        if let aviso = VersionDeApp.avisoVisible(nav.versionDeApp, cerrada: nav.avisoDeVersionCerrado) {
                            AvisoDeVersionView(
                                mensaje: "Hay una versión nueva",
                                alActualizar: { if let url = URL(string: aviso.urlTienda) { abrirURL(url) } },
                                alCerrar: { nav.cerrarAvisoDeVersion(aviso.version) }
                            )
                            .padding(.horizontal, Esp.margen)
                            .padding(.vertical, Esp.s)
                            .background(piel.fondo)
                        }
                        V4BarraPestanasComprador(
                            seleccion: pestanaElegida, proximos: proximos, puntoEnBoletos: hayBoletoHoy, fondo: fondoDeBarra)
                    }
                } contenido: {
                    pestanas
                        .environment(\.medidasComprador, panel)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .dynamicTypeSize(tamano)
        }
        .background(piel.fondo.ignoresSafeArea())
        .task(id: nav.versionBoletos) { await nav.refrescarCuenta(api: sesion.comprador) }
        // La versión mínima: al abrir y al volver a la app (como mucho cada 30 min, ver `comprobarVersion`).
        .task { await nav.comprobarVersion(api: sesion.comprador) }
        // Los guardados con el corazón: al abrir (y al entrar con otra cuenta) se ponen al día con la cuenta.
        .task(id: sesion.usuario?.id) {
            await GuardadosModelo.compartido.sincronizar(api: sesion.comprador, usuarioId: sesion.usuario?.id)
        }
        // Los recordatorios (un día y dos horas antes) se ajustan solos cada vez que la cartera cambia.
        .task(id: nav.carteras) {
            await RecordatoriosLocales.reprogramar(carteras: nav.carteras)
        }
        .onChange(of: escena) { _, nueva in
            if nueva == .active { Task { await nav.comprobarVersion(api: sesion.comprador) } }
        }
        // Obligatoria: una sola pantalla, una sola acción. Lo de abajo no se puede tocar ni leer con VoiceOver.
        .overlay {
            if let obligatoria = versionObligatoria {
                ActualizarAppView(mensaje: obligatoria.mensaje, urlTienda: obligatoria.urlTienda)
                    .transition(.opacity)
            }
        }
    }

    /// Las cuatro secciones. La barra del sistema siempre va oculta: la de abajo es `CompradorBarraPestanas` y la de
    /// iPad es el riel (la pestaña sigue siendo la del `TabView`).
    private var pestanas: some View {
        TabView(selection: pestanaElegida) {
            InicioView()
                .toolbar(.hidden, for: .tabBar)
                .tabItem { Label(CompradorPestana.inicio.titulo, systemImage: CompradorPestana.inicio.icono) }
                .tag(CompradorPestana.inicio)
            BuscarView()
                .toolbar(.hidden, for: .tabBar)
                .tabItem { Label(CompradorPestana.buscar.titulo, systemImage: CompradorPestana.buscar.icono) }
                .tag(CompradorPestana.buscar)
            BoletosView()
                .toolbar(.hidden, for: .tabBar)
                .tabItem { Label(CompradorPestana.boletos.titulo, systemImage: CompradorPestana.boletos.icono) }
                .tag(CompradorPestana.boletos)
            PerfilCompradorView()
                .toolbar(.hidden, for: .tabBar)
                .tabItem { Label(CompradorPestana.perfil.titulo, systemImage: CompradorPestana.perfil.icono) }
                .tag(CompradorPestana.perfil)
        }
        .tint(piel.acento)
    }
}

/// Perfil del comprador: la pantalla común con hasta tres cifras (boletos próximos, eventos asistidos y ventas
/// activas, solo las que tienen datos) y un grupo «Compras». Términos, privacidad y «Eliminar mi cuenta» ya vienen
/// dentro de `PerfilEquipoView`.
@MainActor
struct PerfilCompradorView: View {
    @Environment(CompradorNavegacion.self) private var nav
    @Environment(\.piel) private var piel
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var verVentas = false
    @State private var verAbonos = false
    @State private var verMembresia = false
    @State private var verCompras = false
    @State private var verTransferencias = false
    @State private var verDatos = false
    @State private var verGuardados = false
    @State private var verSiguiendo = false
    @State private var verRecordatorios = false
    @State private var verGustos = false

    private var ventasActivas: Int {
        CompradorLogica.ventasActivas(nav.ventas ?? [])
    }

    private var cifras: [CifraPerfil] {
        guard nav.cuentaCargada else { return [] }
        return CompradorLogica.cifrasComprador(carteras: nav.carteras, ahora: Date(), ventasActivas: ventasActivas)
    }

    private var grupoCompras: GrupoPerfil {
        return GrupoPerfil(titulo: "Compras", filas: [
            DatosFila(
                titulo: "Abonos de temporada",
                icono: "calendar",
                subtitulo: "Compra y consulta tus abonos",
                accion: { verAbonos = true }
            ),
            // Sin contador: «Boletos próximos» ya lo dice la cifra de arriba (COMP-R3-06, no repetir el mismo número).
            DatosFila(
                titulo: "Mis boletos",
                icono: "ticket.fill",
                accion: { nav.pestana = .boletos }
            ),
            DatosFila(
                titulo: "Mis compras",
                icono: "ph_receipt",
                subtitulo: "Recibos, reembolsos y facturas",
                accion: { verCompras = true }
            ),
            DatosFila(
                titulo: "Transferencias",
                icono: "ph_paper_plane_tilt",
                subtitulo: "Los boletos que mandas y recibes",
                accion: { verTransferencias = true }
            ),
            DatosFila(
                titulo: "Guardados",
                icono: "ph_heart",
                subtitulo: subtituloDeGuardados,
                accion: { verGuardados = true }
            ),
            DatosFila(
                titulo: "Siguiendo",
                icono: "ph_user_check",
                subtitulo: "Artistas, recintos y avisos de venta",
                accion: { verSiguiendo = true }
            ),
            DatosFila(
                titulo: "Mis ventas en reventa",
                icono: "tag.fill",
                subtitulo: CompradorLogica.subtituloVentas(activas: ventasActivas),
                accion: { verVentas = true }
            ),
        ])
    }

    private var grupoCuenta: GrupoPerfil {
        GrupoPerfil(titulo: "Cuenta", filas: [
            DatosFila(
                titulo: "Membresía",
                icono: "ph_sparkle",
                colorIcono: ColoresDelPerfil.miCuenta,
                accion: { verMembresia = true }
            ),
            DatosFila(
                titulo: "Datos y seguridad",
                icono: "ph_shield_check",
                subtitulo: "Nombre, celular y contraseña",
                colorIcono: ColoresDelPerfil.miCuenta,
                accion: { verDatos = true }
            ),
            DatosFila(
                titulo: "Recordatorios",
                icono: "ph_bell_ringing",
                subtitulo: subtituloDeRecordatorios,
                colorIcono: ColoresDelPerfil.miCuenta,
                accion: { verRecordatorios = true }
            ),
        ])
    }

    private var subtituloDeRecordatorios: String {
        RecordatoriosLocales.activos ? "Un día y dos horas antes de tus eventos" : "Apagados"
    }

    private var subtituloDeGuardados: String {
        let n: Int = GuardadosModelo.compartido.ids.count
        if n == 0 { return "Los eventos que te interesan" }
        return n == 1 ? "1 evento con corazón" : "\(n) eventos con corazón"
    }

    /// El perfil v4 (teléfono vertical); en iPad o iPhone acostado sigue el de siempre. Con letra grande se reacomoda (cifras en
    /// columna, nombre completo) y se queda en v4.
    private var usaV4: Bool {
        piel.v2 && V4InicioContenido.aplica(ancho: medidas.ancho) && claseVertical != .compact
    }

    /// Las mismas filas de «Compras» de siempre, con su ícono v5 y lo que hace cada una.
    private var comprasV4: [V4PerfilFila] {
        let abonos: () -> Void = { verAbonos = true }
        let boletos: () -> Void = { nav.pestana = .boletos }
        let compras: () -> Void = { verCompras = true }
        let transferencias: () -> Void = { verTransferencias = true }
        let guardados: () -> Void = { verGuardados = true }
        let siguiendo: () -> Void = { verSiguiendo = true }
        let ventas: () -> Void = { verVentas = true }
        return [
            V4PerfilFila(
                titulo: "Abonos de temporada", subtitulo: "Compra y consulta tus abonos",
                icono: V4PerfilIcono.modulo(clave: "abonos", glifo: "calendar-check", color: V4Modulos.lima), accion: abonos),
            V4PerfilFila(
                titulo: "Mis boletos",
                icono: V4PerfilIcono.modulo(clave: "boletos", glifo: "ticket", color: V4Modulos.firma), accion: boletos),
            V4PerfilFila(
                titulo: "Mis compras", subtitulo: "Recibos, reembolsos y facturas",
                icono: V4PerfilIcono.modulo(clave: "compras", glifo: "receipt", color: V4Modulos.azul), accion: compras),
            V4PerfilFila(
                titulo: "Transferencias", subtitulo: "Los boletos que mandas y recibes",
                icono: V4PerfilIcono.modulo(clave: "transferencias", glifo: "paper-plane-tilt", color: V4Modulos.turquesa),
                accion: transferencias),
            V4PerfilFila(
                titulo: "Guardados", subtitulo: subtituloDeGuardados,
                icono: V4PerfilIcono.modulo(clave: "guardados", glifo: "heart", color: V4Modulos.magenta), accion: guardados),
            V4PerfilFila(
                titulo: "Siguiendo", subtitulo: "Artistas, recintos y avisos de venta",
                icono: V4PerfilIcono.modulo(clave: "siguiendo", glifo: "users", color: V4Modulos.violeta), accion: siguiendo),
            V4PerfilFila(
                titulo: "Mis ventas en reventa", subtitulo: CompradorLogica.subtituloVentas(activas: ventasActivas),
                icono: V4PerfilIcono.modulo(clave: "reventa", glifo: "tag", color: V4Modulos.esmeralda), accion: ventas),
        ]
    }

    /// «Datos y seguridad» y «Recordatorios»: van al principio de «Mi cuenta».
    private var cuentaV4: [V4PerfilFila] {
        let datos: () -> Void = { verDatos = true }
        let recordatorios: () -> Void = { verRecordatorios = true }
        let gustos: () -> Void = { verGustos = true }
        let membresia: () -> Void = { verMembresia = true }
        return [
            V4PerfilFila(
                titulo: "Membresía",
                icono: V4PerfilIcono.modulo(clave: "cupones", glifo: "sparkle", color: V4Modulos.firma), accion: membresia),
            V4PerfilFila(
                titulo: "Mis gustos",
                icono: V4PerfilIcono.modulo(clave: "musica", glifo: "music-notes", color: V4Modulos.violeta), accion: gustos),
            V4PerfilFila(
                titulo: "Datos y seguridad", subtitulo: "Nombre, celular y contraseña",
                icono: V4PerfilIcono.modulo(clave: "seguridad", glifo: "shield-check", color: V4Modulos.azul), accion: datos),
            V4PerfilFila(
                titulo: "Recordatorios", subtitulo: subtituloDeRecordatorios,
                icono: V4PerfilIcono.modulo(clave: "recordatorios", glifo: "bell-ringing", color: V4Modulos.ambar),
                accion: recordatorios),
        ]
    }

    /// Cierra lo que se empujó desde el Perfil y abre la pestaña de boletos.
    private func irABoletos() {
        verCompras = false
        verTransferencias = false
        nav.pestana = .boletos
    }

    /// Cierra «Guardados» o «Siguiendo» y abre Buscar (el vacío invita a explorar).
    private func irABuscar() {
        verGuardados = false
        verSiguiendo = false
        nav.pestana = .buscar
    }

    var body: some View {
        NavigationStack {
            Group {
                if usaV4 {
                    V4PerfilComprador(cifras: cifras, compras: comprasV4, cuenta: cuentaV4)
                } else {
                    PerfilEquipoView(cifras: cifras, gruposExtra: [grupoCompras, grupoCuenta])
                        .contenidoCentrado(maximo: Adaptable.anchoForma)
                }
            }
                .toolbar(.hidden, for: .navigationBar)
                .navigationDestination(isPresented: $verVentas) {
                    ReventaView(pestanaInicial: .ventas)
                }
                .navigationDestination(isPresented: $verAbonos) {
                    AbonosView()
                }
                .navigationDestination(isPresented: $verMembresia) {
                    V4MembresiaView()
                }
                .navigationDestination(isPresented: $verCompras) {
                    MisComprasView(alVerBoletos: irABoletos)
                }
                .navigationDestination(isPresented: $verTransferencias) {
                    TransferenciasView(alVerBoletos: irABoletos)
                }
                .navigationDestination(isPresented: $verDatos) {
                    DatosYSeguridadView()
                }
                .navigationDestination(isPresented: $verGuardados) {
                    GuardadosView(alExplorar: irABuscar)
                }
                .navigationDestination(isPresented: $verSiguiendo) {
                    SiguiendoView(alExplorar: irABuscar)
                }
                .navigationDestination(isPresented: $verRecordatorios) {
                    AjustesDeRecordatoriosView()
                }
                .navigationDestination(isPresented: $verGustos) {
                    V4MisGustosView()
                }
        }
    }
}
