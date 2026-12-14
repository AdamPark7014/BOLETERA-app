import Observation
import SwiftUI

/// Búsqueda de eventos. `GET discovery/events?q=` busca en título, recinto, ciudad y género.
/// Los atajos por categoría piden la cartelera y filtran aquí (el API no filtra por categoría con `q`);
/// los filtros de fecha, precio y ciudad también se aplican aquí, sobre lo que ya devolvió el API.
@MainActor
@Observable
final class BuscarModelo {

    enum Fase: Equatable {
        /// Nada que buscar todavía: se enseñan las búsquedas populares, las recientes y los atajos.
        case reposo
        case buscando
        case resultados([EventoCatalogo])
        case fallo(mensaje: String, sinSenal: Bool)
    }

    private(set) var fase: Fase = .reposo
    /// Ciudades que hay en la cartelera, para el filtro de ciudad.
    private(set) var ciudades: [String] = []

    /// Lanza una búsqueda. Con texto espera la pausa del teclado; si la tarea se cancela (llegó otra
    /// tecla) sale sin tocar nada, así una respuesta vieja nunca pisa a una nueva. Con `conFiltros`
    /// (algún filtro puesto) y sin texto, se trae la cartelera completa para filtrarla.
    func buscar(texto: String, categoria: String?, conFiltros: Bool = false, api: ApiComprador) async {
        let limpio = BuscarLogica.consultaLimpia(texto)
        if !BuscarLogica.hayBusqueda(texto: texto, categoria: categoria) && !conFiltros {
            fase = .reposo
            return
        }
        if !limpio.isEmpty {
            do {
                try await Task.sleep(nanoseconds: BuscarLogica.esperaMs * 1_000_000)
            } catch {
                return
            }
        }
        if case .resultados = fase {} else { fase = .buscando }
        do {
            let lista = try await api.eventos(consulta: limpio.isEmpty ? nil : limpio, limite: 40)
            if Task.isCancelled { return }
            if limpio.isEmpty {
                fase = .resultados(CarteleraLogica.filtrar(lista, categoria: categoria))
            } else {
                fase = .resultados(lista)
            }
            if ciudades.isEmpty { ciudades = CompradorLogica.ciudadesPresentes(lista) }
        } catch {
            if esCancelacion(error) || Task.isCancelled { return }
            fase = .fallo(
                mensaje: mensajeDe(error),
                sinSenal: (error as? ApiError)?.esSinSenal ?? false
            )
        }
    }

    /// Pide la cartelera una vez para saber qué ciudades ofrecer en los filtros. Un fallo no molesta.
    func cargarCiudades(api: ApiComprador) async {
        if !ciudades.isEmpty { return }
        guard let lista = try? await api.eventos(limite: 40) else { return }
        ciudades = CompradorLogica.ciudadesPresentes(lista)
    }
}

@MainActor
struct BuscarView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.medidasComprador) private var medidas
    @State private var modelo = BuscarModelo()
    @State private var texto = ""
    @State private var categoria: String?
    @State private var filtros = CompradorFiltros()
    @State private var verFiltros = false
    @State private var recientes: [String] = CompradorRecientes.leer()

    init() {}

    /// Cambia cuando cambia lo que se busca: reinicia la tarea (y con ella la pausa).
    private var claveBusqueda: String {
        texto + "|" + (categoria ?? "") + "|" + (filtros.activos > 0 ? "f" : "")
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) {
                    EncabezadoPantalla(titulo: "Buscar", subtitulo: "Evento, recinto, ciudad o género")
                    barraDeFiltros
                    cuerpo
                }
                .padding(.horizontal, Esp.margen)
                .padding(.top, Esp.s)
                .padding(.bottom, Esp.xl)
                .compradorAnchoLegible()
            }
            .scrollDismissesKeyboard(.interactively)
            .background(piel.fondo.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(piel.fondo, for: .navigationBar)
            .searchable(
                text: $texto,
                placement: .navigationBarDrawer(displayMode: .always),
                prompt: "Busca eventos"
            )
            .onSubmit(of: .search) { guardarReciente(texto) }
            .navigationDestination(for: CarteleraDestino.self) { (destino: CarteleraDestino) in
                CarteleraDestinoVista(destino: destino)
            }
            .sheet(isPresented: $verFiltros) {
                CompradorHojaFiltros(filtros: $filtros, ciudades: modelo.ciudades)
            }
        }
        .task(id: claveBusqueda) {
            await modelo.buscar(
                texto: texto, categoria: categoria, conFiltros: filtros.activos > 0, api: sesion.comprador
            )
        }
        .task { await modelo.cargarCiudades(api: sesion.comprador) }
        .onChange(of: texto) { (_: String, nuevo: String) in
            // Escribir saca de la categoría: la búsqueda por texto manda.
            if !BuscarLogica.consultaLimpia(nuevo).isEmpty { categoria = nil }
        }
        .onChange(of: categoria) { (_: String?, nueva: String?) in
            // Elegir una categoría vacía el texto: se busca por una cosa o por la otra.
            if nueva != nil && !texto.isEmpty { texto = "" }
        }
        .sensoryFeedback(.selection, trigger: filtros)
    }

    /// «Quitar filtros»; `nil` cuando no hay ninguno puesto.
    private var quitarFiltros: (() -> Void)? {
        if filtros.activos == 0 { return nil }
        return { filtros = CompradorFiltros() }
    }

    private func guardarReciente(_ valor: String) {
        let limpio: String = BuscarLogica.consultaLimpia(valor)
        guard !limpio.isEmpty else { return }
        recientes = CompradorRecientes.guardar(limpio)
    }

    // MARK: Filtros

    /// «Filtros» con el número de filtros puestos, cada filtro puesto con el ícono de lo que filtra (tocarlo abre la hoja
    /// para cambiarlo) y UNA sola × al final que los quita todos (COMP-09: había una × por chip, y otra más en el campo).
    private var barraDeFiltros: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Esp.s) {
                ChipBT(
                    titulo: filtros.activos > 0 ? "Filtros · \(filtros.activos)" : "Filtros",
                    icono: "slider.horizontal.3",
                    elegido: filtros.activos > 0
                ) {
                    verFiltros = true
                }
                if filtros.fecha != .cualquiera {
                    ChipBT(titulo: filtros.fecha.etiqueta, icono: "calendar", elegido: true) { verFiltros = true }
                }
                if filtros.precio != .cualquiera {
                    ChipBT(titulo: filtros.precio.etiqueta, icono: "tag.fill", elegido: true) { verFiltros = true }
                }
                if let ciudad = filtros.ciudad {
                    ChipBT(titulo: ciudad, icono: "mappin.and.ellipse", elegido: true) { verFiltros = true }
                }
                if let elegida = categoria {
                    // La categoría elegida se ve como un filtro más; tocarla la quita y regresa a las búsquedas de reposo.
                    ChipBT(
                        titulo: CategoriaEvento.nombre(elegida),
                        icono: CategoriaEvento.icono(elegida),
                        elegido: true
                    ) {
                        categoria = nil
                    }
                }
                if filtros.activos > 0 || categoria != nil {
                    ChipBT(titulo: "Quitar", icono: "xmark") {
                        filtros = CompradorFiltros()
                        categoria = nil
                    }
                }
            }
            .padding(.vertical, 2)
        }
    }

    // MARK: Contenido

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.fase {
        case .reposo:
            reposo
        case .buscando:
            EsqueletoLista(filas: 4, alto: 124)
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                Task {
                    await modelo.buscar(
                        texto: texto, categoria: categoria, conFiltros: filtros.activos > 0, api: sesion.comprador
                    )
                }
            })
        case .resultados(let lista):
            resultados(CompradorLogica.aplicarFiltros(lista, filtros, ahora: Date()), sinFiltrar: lista.count)
        }
    }

    /// Recientes, populares y categorías no se estiran a todo el ancho de una tableta: columna de 720 pt a la izquierda.
    private var reposo: some View {
        VStack(alignment: .leading, spacing: Esp.l) {
            if !recientes.isEmpty {
                VStack(alignment: .leading, spacing: Esp.s) {
                    HStack {
                        Text("Recientes")
                            .font(Tipo.cuerpoSemi)
                            .foregroundStyle(piel.tinta)
                            .accessibilityAddTraits(.isHeader)
                        Spacer(minLength: Esp.m)
                        BotonTexto(titulo: "Borrar", color: piel.tintaSuave, tamano: 14) {
                            CompradorRecientes.borrar()
                            recientes = []
                        }
                    }
                    GrupoBT(filas: recientes.map { (reciente: String) -> DatosFila in
                        DatosFila(titulo: reciente, icono: "clock.arrow.circlepath", chevron: false, accion: {
                            texto = reciente
                        })
                    })
                }
            }
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Búsquedas populares")
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                CompradorFlujo {
                    ForEach(BuscarLogica.populares, id: \.self) { (popular: String) in
                        ChipBT(titulo: popular, icono: "magnifyingglass") {
                            texto = popular
                            guardarReciente(popular)
                        }
                    }
                }
            }
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Busca por categoría")
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                BuscarCategoriasRejilla(categorias: BuscarLogica.categoriasSugeridas, seleccion: $categoria)
            }
        }
        .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
    }

    /// Título y cuántos hay en una línea; si la letra es grande y no caben, uno debajo del otro (nada se corta).
    private func cabeceraDeResultados(titulo: String, cuantos: String) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Esp.s) {
                Text(titulo)
                    .font(Tipo.cuerpoNegrita)
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                Spacer(minLength: Esp.s)
                Text(cuantos)
                    .font(Tipografia.cifra(14, .regular))
                    .foregroundStyle(piel.tintaSuave)
            }
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text(titulo)
                    .font(Tipo.cuerpoNegrita)
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                Text(cuantos)
                    .font(Tipografia.cifra(14, .regular))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
    }

    @ViewBuilder
    private func resultados(_ lista: [EventoCatalogo], sinFiltrar: Int) -> some View {
        if lista.isEmpty {
            VStack(alignment: .leading, spacing: Esp.m) {
                EstadoVacioView(
                    icono: "calendar.badge.exclamationmark",
                    titulo: sinFiltrar > 0 && filtros.activos > 0
                        ? "Ningún evento con esos filtros"
                        : BuscarLogica.mensajeSinResultados(texto: texto, categoria: categoria),
                    detalle: sinFiltrar > 0 && filtros.activos > 0
                        ? "Quita un filtro o prueba con otra fecha."
                        : "Prueba con otra palabra, una ciudad o una categoría.",
                    color: ColorModulo.ambar,
                    accionTitulo: quitarFiltros == nil ? nil : "Quitar filtros",
                    accion: quitarFiltros
                )
                if filtros.activos == 0 {
                    BuscarCategoriasRejilla(categorias: BuscarLogica.categoriasSugeridas, seleccion: $categoria)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: Esp.m) {
                cabeceraDeResultados(
                    titulo: BuscarLogica.tituloResultados(texto: texto, categoria: categoria),
                    cuantos: BuscarLogica.textoResultados(lista.count)
                )
                CarteleraLista(eventos: lista, columnas: CompradorMedidas.columnas(panel: medidas.ancho))
            }
        }
    }
}
