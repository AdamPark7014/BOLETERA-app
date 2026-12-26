import Observation
import SwiftUI

/// Cartelera del comprador: saludo, «Tu boleto de hoy», filtros, destacados con su etiqueta de urgencia y carriles.
/// Datos: `GET discovery/events` (público) y, para «Tu boleto de hoy», la cartera de la cuenta.
/// Sin señal con lista previa: se queda la lista y un aviso.
@MainActor
@Observable
final class InicioModelo {

    private(set) var estado: EstadoCarga<[EventoCatalogo]> = .inicial
    /// Aviso cuando falló un refresco pero ya había lista en pantalla.
    private(set) var aviso: String?
    /// Lo que la persona eligió en los chips (esta semana, ciudad, categoría).
    var filtro = CompradorFiltroInicio()
    @ObservationIgnored private var ultimaCarga: Date?
    @ObservationIgnored private var cargando = false

    /// Segundos tras los que volver a la pestaña refresca la cartelera sola.
    private let vigenciaSegundos: TimeInterval = 120

    func cargarSiHaceFalta(api: ApiComprador) async {
        if let ultima = ultimaCarga, estado.valor != nil, Date().timeIntervalSince(ultima) < vigenciaSegundos {
            return
        }
        await cargar(api: api)
    }

    func cargar(api: ApiComprador) async {
        if cargando { return }
        cargando = true
        defer { cargando = false }
        if estado.valor == nil { estado = .cargando }
        do {
            let lista = try await api.eventos(limite: 40)
            estado = .listo(lista)
            aviso = nil
            ultimaCarga = Date()
            if let elegida = filtro.categoria, !CarteleraLogica.categoriasPresentes(lista).contains(elegida) {
                filtro.categoria = nil
            }
            if let ciudad = filtro.ciudad, !CompradorLogica.ciudadesPresentes(lista).contains(ciudad) {
                filtro.ciudad = nil
            }
        } catch {
            if esCancelacion(error) { return }
            if estado.valor != nil {
                let sinSenal = (error as? ApiError)?.esSinSenal ?? false
                aviso = sinSenal
                    ? "Sin conexión · se muestra la cartelera de la última vez."
                    : mensajeDe(error) + " Se muestra la cartelera de la última vez."
            } else {
                estado = .desde(error)
            }
        }
    }
}

/// Inicio decide su diseño por el ANCHO del panel (no por la orientación): una columna en teléfono vertical, dos o tres
/// columnas de tarjetas en iPad y, cuando el panel es más ancho que alto (iPhone acostado, iPad horizontal), dos
/// paneles: el héroe a la izquierda y las listas a la derecha.
@MainActor
struct InicioView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(\.medidasComprador) private var medidas
    @State private var modelo = InicioModelo()
    /// La foto de la portada está bajo el reloj.
    @State private var fotoBajoElReloj = false
    /// La portada ya se desplazó: sus textos cruzan bajo el reloj.
    @State private var portadaDesplazada = false
    /// Inicio es lo que se está viendo (no otra pestaña ni un evento abierto encima).
    @State private var aLaVista = false
    /// «¿Qué te gusta ver?»: sale sola una vez por cuenta.
    @State private var primeraVez = false

    init() {}

    /// Con la foto bajo el reloj la hora va en blanco. Con Apariencia automática y el teléfono en claro no se puede pedir la hora en
    /// blanco sin cambiar el tema de toda la app: ahí se queda el velo de siempre.
    private var horaSobreLaFoto: Bool {
        fotoBajoElReloj && (piel.oscura || Apariencia.compartida.modoEfectivo(para: .comprador) == .claro)
    }

    var body: some View {
        NavigationStack {
            pagina
                .background(fondoDePagina.ignoresSafeArea())
                // Sin barra de navegación, lo que se desplaza pasaba por debajo del reloj (COMP-05): fondo bajo la barra de estado.
                .modifier(VeloBarraEstadoCondicional(activo: !usaV4))
                .v4ScrimBarraEstado(activo: usaV4 && !horaSobreLaFoto)
                .overlay(alignment: .top) { V4VeloDePortada(activo: usaV4 && horaSobreLaFoto && portadaDesplazada) }
                .onPreferenceChange(V4PortadaBajoElReloj.self) { (bajo: Bool) in fotoBajoElReloj = bajo }
                .onPreferenceChange(V4PortadaDesplazada.self) { (movida: Bool) in portadaDesplazada = movida }
                .onAppear { aLaVista = true }
                .onDisappear { aLaVista = false }
                .toolbar(.hidden, for: .navigationBar)
                .navigationDestination(for: CarteleraDestino.self) { (destino: CarteleraDestino) in
                    CarteleraDestinoVista(destino: destino)
                }
        }
        .preferredColorScheme((aLaVista && horaSobreLaFoto && !piel.oscura) ? ColorScheme.dark : nil)
        .task { await modelo.cargarSiHaceFalta(api: sesion.comprador) }
        .task(id: sesion.usuario?.id) {
            GustosModelo.compartido.abrir(usuarioId: sesion.usuario?.id)
            await GustosModelo.compartido.cargarSeguidos(api: sesion.comprador)
        }
        .onChange(of: cartelera, initial: true) { (_: [EventoCatalogo], nueva: [EventoCatalogo]) in
            if !nueva.isEmpty { GustosModelo.compartido.cartelera = nueva }
        }
        .onChange(of: tocaPreguntar, initial: true) { (_: Bool, toca: Bool) in
            if toca { primeraVez = true }
        }
        .fullScreenCover(isPresented: $primeraVez) {
            V4PrimeraVezView(gustos: GustosModelo.compartido.ofrecidos, yaElegidos: [])
        }
    }

    private var cartelera: [EventoCatalogo] { modelo.estado.valor ?? [] }

    /// Solo con Inicio a la vista: nunca encima de un evento abierto desde una liga ni de la pantalla de actualizar.
    private var tocaPreguntar: Bool {
        if case .obligatoria = nav.versionDeApp { return false }
        return usaV4 && aLaVista && GustosModelo.compartido.tocaPreguntar
    }

    /// Teléfono vertical con el sistema v2: Inicio se ve en el sistema v4 (maqueta 01).
    /// Con el sistema v2 Inicio es siempre v4: teléfono vertical, tablet vertical y dos paneles (tablet horizontal, teléfono acostado).
    private var usaV4: Bool { piel.v2 }

    /// Con dos paneles v4 cada panel se desplaza solo; no va dentro de otro `ScrollView`.
    private var v4EnDosPaneles: [EventoCatalogo]? {
        guard usaV4, V4DisposicionInicio.para(ancho: medidas.ancho, alto: medidas.alto).esDosPaneles else { return nil }
        guard case .listo(let eventos) = modelo.estado, !eventos.isEmpty else { return nil }
        return eventos
    }

    /// El fondo de la pantalla: el v4 en teléfono vertical y el de siempre en iPad y con el teléfono acostado.
    private var fondoDePagina: Color { usaV4 ? piel.v4.bg : piel.fondo }

    // MARK: Páginas

    /// Eventos de la cartelera cuando ya hay lista y el panel pide dos paneles; si no, `nil` (una sola columna).
    private var eventosEnDosPaneles: [EventoCatalogo]? {
        // Dos paneles solo en un teléfono acostado: en iPad apaisado el cartel a toda la altura era un póster vertical
        // gigante (COMP-R6-01); ahí va el cartel ancho arriba y las listas en tres columnas.
        guard !piel.v2 else { return nil }
        guard InicioDisposicionRonda8.usaDosPaneles(ancho: medidas.ancho, alto: medidas.alto) else { return nil }
        guard case .listo(let eventos) = modelo.estado, !eventos.isEmpty else { return nil }
        return eventos
    }

    @ViewBuilder
    private var pagina: some View {
        if let eventos = v4EnDosPaneles {
            InicioContenido(
                eventos: eventos,
                filtro: $modelo.filtro,
                boletosDeHoy: boletosDeHoy,
                abrirBoletos: abrirBoletosDeHoy,
                aviso: modelo.aviso,
                alRefrescar: { await refrescar() }
            )
        } else if let eventos = eventosEnDosPaneles {
            dosPaneles(eventos)
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: piel.v2 ? BtEspacio.s6 : Esp.m) {
                    encabezado
                    cuerpo
                }
                .padding(.top, Esp.s)
                .padding(.bottom, Esp.xl)
                .compradorAnchoLegible(Adaptable.anchoContenido)
            }
            .scrollIndicators(.hidden)
            .refreshable { await refrescar() }
        }
    }

    /// Héroe a la izquierda (46 %) y, a la derecha (54 %), saludo, «Tu boleto de hoy», filtros y listas.
    private func dosPaneles(_ eventos: [EventoCatalogo]) -> some View {
        let util: CGFloat = Adaptable.anchoUtil(medidas.ancho, maximo: Adaptable.anchoContenido)
        let anchoIzquierdo: CGFloat = (util * CompradorMedidas.fraccionHeroe).rounded()
        let anchoDerecho: CGFloat = max(0, util - anchoIzquierdo)
        let altoHeroe: CGFloat = max(Adaptable.altoHeroe(tamano), medidas.alto - 2 * Esp.margen - Esp.l)
        return HStack(alignment: .top, spacing: 0) {
            ScrollView {
                InicioContenido(
                    eventos: eventos,
                    filtro: $modelo.filtro,
                    modo: .soloHeroe,
                    anchoPanel: anchoIzquierdo,
                    altoHeroePanel: altoHeroe
                )
                .padding(.vertical, Esp.margen)
            }
            .scrollIndicators(.hidden)
            .frame(width: anchoIzquierdo)
            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) {
                    encabezado
                    InicioContenido(
                        eventos: eventos,
                        filtro: $modelo.filtro,
                        boletosDeHoy: boletosDeHoy,
                        abrirBoletos: abrirBoletosDeHoy,
                        modo: .sinHeroe,
                        anchoPanel: anchoDerecho
                    )
                }
                .padding(.top, Esp.s)
                .padding(.bottom, Esp.xl)
            }
            .scrollIndicators(.hidden)
            .refreshable { await refrescar() }
            .frame(width: anchoDerecho)
        }
        .compradorAnchoLegible(Adaptable.anchoContenido)
    }

    private func refrescar() async {
        await modelo.cargar(api: sesion.comprador)
        await nav.refrescarCuenta(api: sesion.comprador)
    }

    /// Saludo y, si hace falta, el aviso de que se muestra la cartelera de la última vez.
    @ViewBuilder
    private var encabezado: some View {
        if piel.v2 {
            // v2: sin saludo, sin lema y sin avatar (≈190 pt que no decían qué comprar). Solo el aviso, si lo hay (en v4 lo pinta la
            // propia pantalla, debajo del saludo).
            if let aviso = modelo.aviso, !usaV4 {
                BannerAviso(texto: aviso, tipo: .aviso)
                    .padding(.horizontal, Esp.margen)
            }
        } else {
            VStack(alignment: .leading, spacing: Esp.m) {
                EncabezadoPantalla(
                    titulo: CompradorLogica.saludo(sesion.usuario?.nombreCompleto),
                    subtitulo: "Lo que viene, con boletos de verdad"
                )
                if let aviso = modelo.aviso {
                    BannerAviso(texto: aviso, tipo: .aviso)
                }
            }
            .padding(.horizontal, Esp.margen)
        }
    }

    /// Boletos vigentes de eventos de hoy, de la cartera que lee la raíz.
    private var boletosDeHoy: [CompradorBoletoDeEvento] {
        CompradorLogica.boletosDeHoy(nav.carteras, ahora: Date())
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            if usaV4 {
                V4EsqueletoInicio()
                    .padding(.horizontal, V4Espacio.margen)
                    .frame(maxWidth: V4DisposicionInicio.columnaDeTableta)
                    .frame(maxWidth: .infinity)
            } else {
                CompradorEsqueletoInicio()
                    .padding(.horizontal, Esp.margen)
            }
        case .fallo(let mensaje, let sinSenal):
            if usaV4 {
                V4EstadoError(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await modelo.cargar(api: sesion.comprador) }
                })
                .padding(.horizontal, V4Espacio.margen)
                .frame(maxWidth: V4DisposicionInicio.columnaDeTableta)
                .frame(maxWidth: .infinity)
            } else {
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await modelo.cargar(api: sesion.comprador) }
                })
                .padding(.horizontal, Esp.margen)
            }
        case .listo(let eventos):
            if eventos.isEmpty {
                if usaV4 {
                    V4EstadoPantalla(
                        clave: "calendario", glifo: "calendar-dots", color: V4Modulos.coral,
                        titulo: "Aún no hay eventos",
                        detalle: "Vuelve pronto: aquí aparecen los próximos eventos con boletos.",
                        accionTitulo: "Actualizar", accionGlifo: "arrow-clockwise",
                        accion: { Task { await modelo.cargar(api: sesion.comprador) } }
                    )
                    .padding(.horizontal, V4Espacio.margen)
                    .frame(maxWidth: V4DisposicionInicio.columnaDeTableta)
                    .frame(maxWidth: .infinity)
                } else {
                    EstadoVacioView(
                        icono: "ticket.fill",
                        titulo: "Aún no hay eventos",
                        detalle: "Vuelve pronto: aquí aparecen los próximos eventos con boletos.",
                        color: BtAccion.marca,
                        accionTitulo: "Actualizar",
                        accion: { Task { await modelo.cargar(api: sesion.comprador) } }
                    )
                    .padding(.horizontal, Esp.margen)
                }
            } else {
                InicioContenido(
                    eventos: eventos,
                    filtro: $modelo.filtro,
                    boletosDeHoy: boletosDeHoy,
                    abrirBoletos: abrirBoletosDeHoy,
                    aviso: modelo.aviso
                )
            }
        }
    }

    private func abrirBoletosDeHoy() {
        if let evento = boletosDeHoy.first?.cartera.event {
            nav.irABoletos(abrirEvento: evento.id)
        } else {
            nav.pestana = .boletos
        }
    }
}

/// El velo de la barra de estado, solo cuando se pide.
private struct VeloBarraEstadoCondicional: ViewModifier {
    let activo: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        // Siempre puesto y solo transparente cuando no toca: con un `if` la pantalla entera cambiaba de identidad al cruzar el umbral
        // (y perdía su desplazamiento). En la captura inicio-desplazado el velo no se veía y «Música» se encimaba con la hora.
        content.scrimBarraEstado(visible: activo)
    }
}

/// Qué parte de Inicio pinta un `InicioContenido`: todo junto, solo el héroe (panel izquierdo) o todo menos el héroe
/// (panel derecho).
enum InicioModo {
    case unico
    case soloHeroe
    case sinHeroe
}

/// El alto del héroe de Inicio en una sola columna. Con letra grande el héroe crece con el texto (hasta 550 pt) y el precio,
/// que va al pie, quedaba bajo el pliegue y bajo la barra de pestañas (COMP-R3-03): se topa a la mitad de la ventana.
enum HeroeInicio {
    /// Lo menos que mide el héroe aunque la ventana sea chica.
    static let minimo: CGFloat = 320
    /// Fracción de la ventana que puede ocupar con letra grande.
    static let fraccionMaxima: CGFloat = 0.5

    static func alto(base: CGFloat, letraGrande: Bool, ventana: CGFloat) -> CGFloat {
        guard letraGrande, ventana > 0 else { return base }
        return min(base, max(minimo, ventana * fraccionMaxima))
    }
}

/// «Tu boleto de hoy», filtros, destacados y carriles, ya con eventos en mano. Se acomoda por el ancho del panel que le
/// toca: columnas de tarjetas, páginas del héroe y tarjetas de carril salen de `Adaptable`.
struct InicioContenido: View {
    @Environment(CompradorNavegacion.self) private var nav
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(\.medidasComprador) private var medidas
    let eventos: [EventoCatalogo]
    @Binding var filtro: CompradorFiltroInicio
    var boletosDeHoy: [CompradorBoletoDeEvento] = []
    var abrirBoletos: () -> Void = {}
    var modo: InicioModo = .unico
    /// Ancho del panel donde va. `nil` = el del contenido del comprador (la ventana menos el riel).
    var anchoPanel: CGFloat? = nil
    /// Alto del héroe cuando llena el panel izquierdo. `nil` = el que sale de `Adaptable.altoHeroe`.
    var altoHeroePanel: CGFloat? = nil
    /// El aviso de «se muestra la cartelera de la última vez»: la pantalla v4 lo pinta debajo del saludo.
    var aviso: String? = nil
    /// Jalar para actualizar cuando la pantalla v4 se desplaza por paneles.
    var alRefrescar: (() async -> Void)? = nil
    @State private var eligiendoCiudad = false
    @State private var paginaHeroe: String?

    private var anchoDelPanel: CGFloat { anchoPanel ?? medidas.ancho }

    private var columnas: Int { CompradorMedidas.columnas(panel: anchoDelPanel) }

    /// Maqueta 01: en teléfono vertical con el sistema v2 (una sola columna): un evento principal, fichas y una lista plana.
    /// En iPad y con el teléfono acostado sigue la portada de siempre (héroe, carriles y columnas).
    private var enMaqueta: Bool { piel.v2 && modo == .unico }

    var body: some View {
        let ahora = Date()
        let categorias: [String] = CarteleraLogica.categoriasPresentes(eventos)
        let ciudades: [String] = CompradorLogica.ciudadesPresentes(eventos)

        VStack(alignment: .leading, spacing: piel.v2 ? BtEspacio.s6 : Esp.m) {
            if modo == .soloHeroe {
                heroe(CompradorLogica.elegirDestacados(eventos), ahora: ahora)
            } else if enMaqueta {
                V4InicioContenido(
                    eventos: eventos, filtro: $filtro, aviso: aviso,
                    elegirCiudad: { eligiendoCiudad = true }, alRefrescar: alRefrescar)
            } else if piel.v2 {
                // v2: primero lo que se compra (el héroe), luego el boleto de hoy, los chips y los carriles.
                if modo == .unico && !filtro.hayFiltros {
                    heroe(CompradorLogica.elegirDestacados(eventos), ahora: ahora)
                } else if modo == .unico {
                    barraSuperior(sobreImagen: false, ciudades: ciudades)
                        .padding(.horizontal, Esp.margen)
                }
                if !boletosDeHoy.isEmpty {
                    CompradorBoletoDeHoyTarjeta(boletos: boletosDeHoy, accion: abrirBoletos)
                        .padding(.horizontal, Esp.margen)
                }
                chips(categorias: categorias, ciudades: ciudades)
                if filtro.hayFiltros {
                    resultados(ahora: ahora)
                } else {
                    portada(ahora: ahora)
                }
            } else {
                if !boletosDeHoy.isEmpty {
                    CompradorBoletoDeHoyTarjeta(boletos: boletosDeHoy, accion: abrirBoletos)
                        .padding(.horizontal, Esp.margen)
                }
                chips(categorias: categorias, ciudades: ciudades)
                if filtro.hayFiltros {
                    resultados(ahora: ahora)
                } else {
                    portada(ahora: ahora)
                }
            }
        }
        .hojaEleccion(
            $eligiendoCiudad,
            titulo: "Ciudad",
            opciones: opcionesDeCiudad(ciudades)
        ) { (opcion: OpcionHoja) in
            filtro.ciudad = opcion.clave == claveTodas ? nil : opcion.clave
        }
        .sensoryFeedback(.selection, trigger: filtro)
    }

    // MARK: Filtros

    private let claveTodas = "__todas__"

    private func opcionesDeCiudad(_ ciudades: [String]) -> [OpcionHoja] {
        var opciones: [OpcionHoja] = [
            OpcionHoja(clave: claveTodas, titulo: "Todas las ciudades", elegida: filtro.ciudad == nil),
        ]
        for ciudad in ciudades {
            opciones.append(
                OpcionHoja(clave: ciudad, titulo: ciudad, elegida: CompradorLogica.mismaCiudad(filtro.ciudad, ciudad))
            )
        }
        return opciones
    }

    private func chips(categorias: [String], ciudades: [String]) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Esp.s) {
                ChipBT(titulo: "Todo", icono: piel.v2 ? nil : "square.grid.2x2.fill", elegido: !filtro.hayFiltros) {
                    filtro = CompradorFiltroInicio()
                }
                ChipBT(titulo: "Esta semana", icono: piel.v2 ? nil : "calendar", elegido: filtro.estaSemana) {
                    filtro.estaSemana.toggle()
                }
                if ciudades.count > 1 && !enMaqueta {
                    ChipBT(titulo: filtro.ciudad ?? "Ciudad", icono: piel.v2 ? nil : "mappin.and.ellipse", elegido: filtro.ciudad != nil) {
                        eligiendoCiudad = true
                    }
                }
                if categorias.count > 1 {
                    ForEach(categorias, id: \.self) { (clave: String) in
                        ChipBT(
                            titulo: CategoriaEvento.nombre(clave),
                            icono: piel.v2 ? nil : CategoriaEvento.icono(clave),
                            elegido: filtro.categoria == clave
                        ) {
                            filtro.categoria = filtro.categoria == clave ? nil : clave
                        }
                    }
                }
            }
            .padding(.vertical, Esp.mini / 2)
        }
        .contentMargins(.horizontal, Esp.margen, for: .scrollContent)
    }

    // MARK: Con filtros

    @ViewBuilder
    private func resultados(ahora: Date) -> some View {
        let filtrados: [EventoCatalogo] = CompradorLogica.filtrarInicio(eventos, filtro, ahora: ahora)
        tituloDeSeccion(CompradorLogica.tituloLista(filtro))
            .padding(.horizontal, Esp.margen)
        if filtrados.isEmpty {
            EstadoVacioView(
                icono: "line.3.horizontal.decrease.circle",
                titulo: "No hay eventos con esos filtros",
                detalle: "Prueba con otra ciudad o categoría.",
                color: BtAccion.marca,
                accionTitulo: "Quitar filtros",
                accion: { filtro = CompradorFiltroInicio() }
            )
            .padding(.horizontal, Esp.margen)
        } else {
            CarteleraLista(eventos: filtrados, columnas: columnas)
                .padding(.horizontal, Esp.margen)
        }
    }

    // MARK: Maqueta 01

    /// Teléfono vertical (v2): la ciudad y la lupa, el boleto de hoy si lo hay, UN evento principal con un solo botón dorado,
    /// las fichas de filtro y una lista plana. Con filtros no hay evento principal: la lista es el resultado.
    @ViewBuilder
    private func maqueta(ciudades: [String], categorias: [String], ahora: Date) -> some View {
        barraSuperior(sobreImagen: false, ciudades: ciudades)
            .padding(.horizontal, Esp.margen)
        if !boletosDeHoy.isEmpty {
            CompradorBoletoDeHoyTarjeta(boletos: boletosDeHoy, accion: abrirBoletos)
                .padding(.horizontal, Esp.margen)
        }
        let principal: EventoCatalogo? = filtro.hayFiltros ? nil : InicioMaquetaLogica.principal(eventos)
        if let principal {
            InicioPrincipalTarjeta(evento: principal, ahora: ahora)
                .padding(.horizontal, Esp.margen)
        }
        chips(categorias: categorias, ciudades: ciudades)
        let base: [EventoCatalogo] = filtro.hayFiltros ? CompradorLogica.filtrarInicio(eventos, filtro, ahora: ahora) : eventos
        let lista: [EventoCatalogo] = InicioMaquetaLogica.lista(base, sin: principal)
        if lista.isEmpty {
            if filtro.hayFiltros {
                tituloDeSeccion(CompradorLogica.tituloLista(filtro))
                    .padding(.horizontal, Esp.margen)
                EstadoVacioView(
                    icono: "line.3.horizontal.decrease.circle",
                    titulo: "No hay eventos con esos filtros",
                    detalle: "Prueba con otra categoría u otra semana.",
                    color: BtAccion.marca,
                    accionTitulo: "Quitar filtros",
                    accion: { filtro = CompradorFiltroInicio() }
                )
                .padding(.horizontal, Esp.margen)
            }
        } else {
            VStack(alignment: .leading, spacing: Esp.s) {
                tituloDeSeccion(filtro.hayFiltros ? CompradorLogica.tituloLista(filtro) : "Próximos eventos")
                InicioListaPlana(eventos: lista, ahora: ahora)
            }
            .padding(.horizontal, Esp.margen)
        }
    }

    // MARK: Portada

    @ViewBuilder
    private func portada(ahora: Date) -> some View {
        let destacados: [EventoCatalogo] = CompradorLogica.elegirDestacados(eventos)
        let carriles: [CompradorCarril] = CompradorLogica.armarCarriles(
            eventos, ahora: ahora, yaMostrados: Set(destacados.map { (e: EventoCatalogo) -> String in e.id })
        )
        if modo == .unico && !piel.v2 {
            heroe(destacados, ahora: ahora)
        }
        ForEach(carriles) { (carril: CompradorCarril) in
            carrilVista(carril)
        }
    }

    /// Los destacados: páginas de `Adaptable.anchoPaginaHeroe` (toda la fila en teléfono; ~560 pt con la siguiente
    /// asomada desde 600 pt), del alto que pide la letra, y los puntos de página debajo.
    @ViewBuilder
    private func heroe(_ destacados: [EventoCatalogo], ahora: Date) -> some View {
        if !destacados.isEmpty {
            let util: CGFloat = Adaptable.anchoUtil(anchoDelPanel, maximo: Adaptable.anchoContenido)
            let pagina: CGFloat = destacados.count > 1
                ? Adaptable.anchoPaginaHeroe(anchoPanel: util)
                : max(0, util - 2 * Adaptable.margen)
            let base: CGFloat = Adaptable.altoHeroe(tamano)
            let alto: CGFloat = altoHeroePanel
                ?? HeroeInicio.alto(base: base, letraGrande: Adaptable.esLetraGrande(tamano), ventana: medidas.alto)
            let actual: Int = destacados.firstIndex { (e: EventoCatalogo) -> Bool in e.id == paginaHeroe } ?? 0
            VStack(spacing: Esp.s) {
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(spacing: Esp.m) {
                        ForEach(destacados) { (evento: EventoCatalogo) in
                            NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                                CarteleraDestacado(
                                    evento: evento,
                                    etiqueta: CompradorLogica.etiquetaUrgencia(evento, ahora: ahora),
                                    alto: alto
                                )
                            }
                            .buttonStyle(EstiloPresionado())
                            .frame(width: pagina)
                            .id(evento.id)
                        }
                    }
                    .scrollTargetLayout()
                }
                .contentMargins(.horizontal, Esp.margen, for: .scrollContent)
                .scrollTargetBehavior(.viewAligned)
                .scrollPosition(id: $paginaHeroe)
                // v2: la ciudad y la lupa flotan sobre el cartel (vidrio); las barras de página van sobre el borde de abajo.
                .overlay(alignment: .top) {
                    if piel.v2 {
                        barraSuperior(sobreImagen: true, ciudades: CompradorLogica.ciudadesPresentes(eventos))
                            .padding(.horizontal, Esp.margen)
                            .padding(.top, Esp.s)
                    }
                }
                .overlay(alignment: .bottom) {
                    if piel.v2 && destacados.count > 1 {
                        barrasDePagina(total: destacados.count, actual: actual)
                            .padding(.bottom, Esp.s)
                    }
                }
                if !piel.v2 && destacados.count > 1 {
                    puntosDePagina(total: destacados.count, actual: actual)
                }
            }
        }
    }

    // MARK: v2: barra de arriba y títulos

    /// La ciudad (pastilla de vidrio, abre la hoja de ciudades si hay más de una) y la lupa (lleva a Buscar).
    @ViewBuilder
    private func barraSuperior(sobreImagen: Bool, ciudades: [String]) -> some View {
        HStack(spacing: Esp.s) {
            let ciudad: String = filtro.ciudad ?? ciudades.first ?? "Todas las ciudades"
            Button {
                if ciudades.count > 1 { eligiendoCiudad = true }
            } label: {
                HStack(spacing: 6) {
                    IconoBT("ph_map_pin", tam: 16, relleno: false)
                    Text(ciudad).btRol(BtLetra.callout).lineLimit(1)
                    if ciudades.count > 1 { IconoBT("ph_caret_down", tam: 14) }
                }
                .foregroundStyle(sobreImagen ? Color.white : piel.tinta)
                .padding(.horizontal, 14)
                .frame(minHeight: BtTamano.tactilMinimo - 4)
                .modifier(PildoraDeBarra(sobreImagen: sobreImagen))
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Ciudad: \(ciudad)")
            .accessibilityHint(ciudades.count > 1 ? "Cambia la ciudad" : "")
            Spacer(minLength: 0)
            Button {
                nav.pestana = .buscar
            } label: {
                IconoBT("ph_magnifying_glass", tam: 22)
                    .foregroundStyle(sobreImagen ? Color.white : piel.tinta)
                    .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                    .modifier(PildoraDeBarra(sobreImagen: sobreImagen))
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Buscar")
        }
    }

    /// Título de una sección: Archivo en sentido normal (las mayúsculas solo van en el héroe).
    @ViewBuilder
    private func tituloDeSeccion(_ texto: String) -> some View {
        if piel.v2 {
            Text(texto)
                .btRol(BtLetra.headline)
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
        } else {
            Text(texto.uppercased())
                .font(Tipografia.titulo(22))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
        }
    }

    /// Barras de página del héroe (v2): la activa es oro y más larga.
    private func barrasDePagina(total: Int, actual: Int) -> some View {
        HStack(spacing: 6) {
            ForEach(0..<total, id: \.self) { (indice: Int) in
                Capsule()
                    .fill(indice == actual ? BtTemas.noche.gold : Color.white.opacity(0.38))
                    .frame(width: indice == actual ? 28 : 12, height: 4)
            }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Destacado \(actual + 1) de \(total)")
    }

    private func puntosDePagina(total: Int, actual: Int) -> some View {
        let lado: CGFloat = Esp.s - Esp.mini / 2
        return HStack(spacing: Esp.mini) {
            ForEach(0..<total, id: \.self) { (indice: Int) in
                Capsule()
                    .fill(indice == actual ? piel.acento : piel.borde)
                    .frame(width: indice == actual ? lado * 3 : lado, height: lado)
            }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Destacado \(actual + 1) de \(total)")
    }

    /// «Más para ti» y «Próximos eventos» son una lista (en columnas si hay ancho); el resto, filas de tarjetas que se
    /// deslizan de lado, con el ancho que pide la letra.
    @ViewBuilder
    private func carrilVista(_ carril: CompradorCarril) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            tituloDeSeccion(carril.titulo)
                .padding(.horizontal, Esp.margen)
            let anchoTarjeta: CGFloat = Adaptable.anchoTarjeta(tamano, anchoPantalla: anchoDelPanel)
            if carril.clave == "mas" {
                CarteleraLista(eventos: carril.eventos, columnas: columnas)
                    .padding(.horizontal, Esp.margen)
            } else if CompradorCarrilTableta.enRejilla(
                cantidad: carril.eventos.count, anchoPanel: anchoDelPanel, anchoTarjeta: anchoTarjeta
            ) {
                // iPad: con pocos eventos el carril no deja la mitad del panel vacío; llena el ancho en columnas.
                CarteleraLista(
                    eventos: carril.eventos,
                    columnas: CompradorCarrilTableta.columnas(delPanel: columnas, cantidad: carril.eventos.count)
                )
                .padding(.horizontal, Esp.margen)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    // COMP-R4-01: HStack y no LazyHStack. El carril perezoso mide su alto con las tarjetas que ya dibujó y, si la
                    // primera tenía el título en un renglón, recortaba el precio «desde $…» de la que lo tiene en dos. Con todas
                    // las tarjetas medidas, el carril toma el alto de la más alta y ninguna pierde el precio.
                    HStack(alignment: .top, spacing: Esp.m) {
                        ForEach(carril.eventos) { (evento: EventoCatalogo) in
                            NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                                CarteleraTarjetaCompacta(evento: evento, ancho: anchoTarjeta)
                            }
                            .buttonStyle(EstiloPresionado())
                            .conCorazon(evento.id, titulo: evento.title, margen: 2)
                        }
                    }
                }
                .contentMargins(.horizontal, Esp.margen, for: .scrollContent)
            }
        }
    }
}

/// El fondo de la ciudad y la lupa: vidrio sobre el cartel; superficie 2 con filete cuando van sobre el fondo de la pantalla.
private struct PildoraDeBarra: ViewModifier {
    @Environment(\.piel) private var piel
    let sobreImagen: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if sobreImagen {
            content.btVidrio()
        } else {
            content
                .background(piel.bt.surface2, in: Capsule())
                .overlay(Capsule().stroke(piel.bt.hairline, lineWidth: 1))
        }
    }
}
