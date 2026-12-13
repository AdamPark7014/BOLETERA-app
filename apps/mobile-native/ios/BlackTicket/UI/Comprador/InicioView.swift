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

@MainActor
struct InicioView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav
    @Environment(\.piel) private var piel
    @State private var modelo = InicioModelo()

    init() {}

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) {
                    EncabezadoPantalla(
                        titulo: CompradorLogica.saludo(sesion.usuario?.nombreCompleto),
                        subtitulo: "Lo que viene, con boletos de verdad"
                    )
                    if let aviso = modelo.aviso {
                        BannerAviso(texto: aviso, tipo: .aviso)
                    }
                    cuerpo
                }
                .padding(.horizontal, Esp.margen)
                .padding(.top, Esp.s)
                .padding(.bottom, Esp.xl)
                .compradorAnchoLegible(840)
            }
            .scrollIndicators(.hidden)
            .refreshable {
                await modelo.cargar(api: sesion.comprador)
                await nav.refrescarCuenta(api: sesion.comprador)
            }
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: CarteleraDestino.self) { (destino: CarteleraDestino) in
                CarteleraDestinoVista(destino: destino)
            }
        }
        .task { await modelo.cargarSiHaceFalta(api: sesion.comprador) }
    }

    /// Boletos vigentes de eventos de hoy, de la cartera que lee la raíz.
    private var boletosDeHoy: [CompradorBoletoDeEvento] {
        CompradorLogica.boletosDeHoy(nav.carteras, ahora: Date())
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            CompradorEsqueletoInicio()
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                Task { await modelo.cargar(api: sesion.comprador) }
            })
        case .listo(let eventos):
            if eventos.isEmpty {
                EstadoVacioView(
                    icono: "ticket.fill",
                    titulo: "Aún no hay eventos",
                    detalle: "Vuelve pronto: aquí aparecen los próximos eventos con boletos.",
                    color: ColorModulo.oro,
                    accionTitulo: "Actualizar",
                    accion: { Task { await modelo.cargar(api: sesion.comprador) } }
                )
            } else {
                InicioContenido(
                    eventos: eventos,
                    filtro: $modelo.filtro,
                    boletosDeHoy: boletosDeHoy,
                    abrirBoletos: abrirBoletosDeHoy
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

/// «Tu boleto de hoy», filtros, destacados y carriles, ya con eventos en mano.
struct InicioContenido: View {
    @Environment(\.piel) private var piel
    let eventos: [EventoCatalogo]
    @Binding var filtro: CompradorFiltroInicio
    var boletosDeHoy: [CompradorBoletoDeEvento] = []
    var abrirBoletos: () -> Void = {}
    @State private var eligiendoCiudad = false

    var body: some View {
        let ahora = Date()
        let categorias: [String] = CarteleraLogica.categoriasPresentes(eventos)
        let ciudades: [String] = CompradorLogica.ciudadesPresentes(eventos)

        VStack(alignment: .leading, spacing: Esp.m) {
            if !boletosDeHoy.isEmpty {
                CompradorBoletoDeHoyTarjeta(boletos: boletosDeHoy, accion: abrirBoletos)
            }
            chips(categorias: categorias, ciudades: ciudades)
            if filtro.hayFiltros {
                resultados(ahora: ahora)
            } else {
                portada(ahora: ahora)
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
                ChipBT(titulo: "Todo", icono: "square.grid.2x2.fill", elegido: !filtro.hayFiltros) {
                    filtro = CompradorFiltroInicio()
                }
                ChipBT(titulo: "Esta semana", icono: "calendar", elegido: filtro.estaSemana) {
                    filtro.estaSemana.toggle()
                }
                if ciudades.count > 1 {
                    ChipBT(titulo: filtro.ciudad ?? "Ciudad", icono: "mappin.and.ellipse", elegido: filtro.ciudad != nil) {
                        eligiendoCiudad = true
                    }
                }
                if categorias.count > 1 {
                    ForEach(categorias, id: \.self) { (clave: String) in
                        ChipBT(
                            titulo: CategoriaEvento.nombre(clave),
                            icono: CategoriaEvento.icono(clave),
                            elegido: filtro.categoria == clave
                        ) {
                            filtro.categoria = filtro.categoria == clave ? nil : clave
                        }
                    }
                }
            }
            .padding(.vertical, 2)
        }
    }

    // MARK: Con filtros

    @ViewBuilder
    private func resultados(ahora: Date) -> some View {
        let filtrados: [EventoCatalogo] = CompradorLogica.filtrarInicio(eventos, filtro, ahora: ahora)
        Text(CompradorLogica.tituloLista(filtro).uppercased())
            .font(Tipografia.titulo(22))
            .foregroundStyle(piel.tinta)
            .accessibilityAddTraits(.isHeader)
        if filtrados.isEmpty {
            EstadoVacioView(
                icono: "line.3.horizontal.decrease.circle",
                titulo: "No hay eventos con esos filtros",
                detalle: "Prueba con otra ciudad o categoría.",
                color: ColorModulo.oro,
                accionTitulo: "Quitar filtros",
                accion: { filtro = CompradorFiltroInicio() }
            )
        } else {
            CarteleraLista(eventos: filtrados)
        }
    }

    // MARK: Portada

    @ViewBuilder
    private func portada(ahora: Date) -> some View {
        let destacados: [EventoCatalogo] = CompradorLogica.elegirDestacados(eventos)
        let carriles: [CompradorCarril] = CompradorLogica.armarCarriles(
            eventos, ahora: ahora, yaMostrados: Set(destacados.map { (e: EventoCatalogo) -> String in e.id })
        )
        carrusel(destacados, ahora: ahora)
        ForEach(carriles) { (carril: CompradorCarril) in
            carrilVista(carril)
        }
    }

    private func carrusel(_ destacados: [EventoCatalogo], ahora: Date) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            LazyHStack(spacing: Esp.m) {
                ForEach(destacados) { (evento: EventoCatalogo) in
                    NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                        CarteleraDestacado(
                            evento: evento,
                            etiqueta: CompradorLogica.etiquetaUrgencia(evento, ahora: ahora)
                        )
                    }
                    .buttonStyle(EstiloPresionado())
                    .containerRelativeFrame(.horizontal) { (ancho: CGFloat, _: Axis) -> CGFloat in
                        destacados.count > 1 ? ancho * 0.88 : ancho
                    }
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.viewAligned)
    }

    /// «Más para ti» y «Próximos eventos» son una lista; el resto, filas de tarjetas que se deslizan de lado.
    @ViewBuilder
    private func carrilVista(_ carril: CompradorCarril) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(carril.titulo.uppercased())
                .font(Tipografia.titulo(22))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            if carril.clave == "mas" {
                CarteleraLista(eventos: carril.eventos)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(alignment: .top, spacing: Esp.m) {
                        ForEach(carril.eventos) { (evento: EventoCatalogo) in
                            NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                                CarteleraTarjetaCompacta(evento: evento)
                            }
                            .buttonStyle(EstiloPresionado())
                        }
                    }
                }
            }
        }
    }
}
