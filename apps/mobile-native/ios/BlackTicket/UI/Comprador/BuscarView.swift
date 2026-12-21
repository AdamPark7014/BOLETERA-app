import Observation
import SwiftUI

/// Búsqueda de eventos con lenguaje natural. Al mandar la búsqueda se usa `POST smart-search` (entiende «rock este fin
/// en CDMX, menos de $800» y devuelve los chips de lo que entendió); si falla, tarda o el servidor la limita, cae a
/// `GET discovery/events?q=` (título, recinto, ciudad y género) SIN mostrar error. Mientras se escribe salen
/// sugerencias (`GET smart-search/suggest`, con artistas reales). Los atajos por categoría piden la cartelera y filtran
/// aquí (el API no filtra por categoría con `q`); los filtros de fecha, precio y ciudad también se aplican aquí, sobre lo
/// que ya devolvió el API.
@MainActor
@Observable
final class BuscarModelo {

    enum Fase: Equatable {
        /// Nada que buscar todavía: se enseñan las búsquedas populares, las recientes y los atajos.
        case reposo
        case buscando
        /// Una lista sin chips: la cartelera filtrada o la búsqueda normal.
        case resultados([EventoCatalogo])
        /// Lo que entendió el buscador inteligente, con sus chips.
        case entendida(BusquedaEntendida)
        case fallo(mensaje: String, sinSenal: Bool)
    }

    private(set) var fase: Fase = .reposo
    /// Ciudades que hay en la cartelera, para el filtro de ciudad.
    private(set) var ciudades: [String] = []
    /// Lo que coincide con lo que se lleva escrito (artistas, eventos, recintos y ciudades).
    private(set) var sugerencias: SugerenciasBusqueda = .vacia
    private(set) var sugiriendo = false
    /// La frase con la que se pidió lo que se ve; `nil` si lo que se ve no viene de una frase escrita.
    private(set) var consulta: String?

    /// Los eventos de la cartelera por id: ponen el precio final a los resultados de la búsqueda inteligente.
    @ObservationIgnored private var catalogo: [String: EventoCatalogo] = [:]

    private var hayContenido: Bool {
        switch fase {
        case .resultados, .entendida: return true
        default: return false
        }
    }

    // MARK: Buscar una frase

    /// Manda la frase escrita. Con 2 letras o más usa la búsqueda inteligente (con su caída a la normal); con una sola,
    /// la normal. Si la tarea se cancela (llegó otra búsqueda) sale sin tocar nada: una respuesta vieja nunca pisa a
    /// una nueva.
    func buscarFrase(_ frase: String, api: ApiComprador, sesionId: String) async {
        let limpia: String = BuscarLogica.consultaLimpia(frase)
        guard !limpia.isEmpty else {
            consulta = nil
            fase = .reposo
            return
        }
        consulta = limpia
        if !hayContenido { fase = .buscando }
        let conocidos: [String: EventoCatalogo] = catalogo
        do {
            let resultado: ResultadoDeBusqueda
            if BuscarInteligenteLogica.frasePermitida(limpia) == nil {
                resultado = .normal(try await api.eventos(consulta: limpia, limite: 40))
            } else {
                resultado = try await BuscarFlujo.resolver(
                    inteligente: { try await api.busquedaInteligente(frase: limpia, sesionId: sesionId, catalogo: conocidos) },
                    normal: { try await api.eventos(consulta: limpia, limite: 40) }
                )
            }
            if Task.isCancelled { return }
            switch resultado {
            case .entendida(let busqueda):
                fase = .entendida(busqueda)
            case .normal(let lista):
                registrarCartelera(lista)
                fase = .resultados(lista)
            }
        } catch {
            if esCancelacion(error) || Task.isCancelled { return }
            fase = .fallo(
                mensaje: mensajeDe(error),
                sinSenal: (error as? ApiError)?.esSinSenal ?? false
            )
        }
    }

    // MARK: Sin frase: categoría o filtros

    /// Sin texto: con una categoría elegida o algún filtro puesto se trae la cartelera completa para filtrarla; sin
    /// nada, se vuelve al reposo.
    func mostrarCartelera(categoria: String?, conFiltros: Bool, api: ApiComprador) async {
        consulta = nil
        if !BuscarLogica.hayBusqueda(texto: "", categoria: categoria) && !conFiltros {
            fase = .reposo
            return
        }
        if !hayContenido { fase = .buscando }
        do {
            let lista: [EventoCatalogo] = try await api.eventos(consulta: nil, limite: 40)
            if Task.isCancelled { return }
            registrarCartelera(lista)
            fase = .resultados(CarteleraLogica.filtrar(lista, categoria: categoria))
        } catch {
            if esCancelacion(error) || Task.isCancelled { return }
            fase = .fallo(
                mensaje: mensajeDe(error),
                sinSenal: (error as? ApiError)?.esSinSenal ?? false
            )
        }
    }

    // MARK: Sugerencias

    /// Pide las sugerencias de lo que se lleva escrito, con una pausa tras la última tecla. Con menos de 2 letras o con
    /// la misma frase que ya se mandó no hay nada que sugerir. Un fallo no molesta: solo no hay sugerencias.
    func sugerir(_ texto: String, enviada: String?, api: ApiComprador) async {
        let limpio: String = BuscarLogica.consultaLimpia(texto)
        guard let frase = BuscarInteligenteLogica.frasePermitida(limpio) else {
            sugerencias = .vacia
            sugiriendo = false
            return
        }
        if let enviada, enviada == limpio {
            sugiriendo = false
            return
        }
        do {
            try await Task.sleep(nanoseconds: BuscarInteligenteLogica.esperaSugerenciasMs * 1_000_000)
        } catch {
            return
        }
        sugiriendo = true
        let lista: SugerenciasBusqueda? = try? await api.sugerencias(texto: frase)
        if Task.isCancelled { return }
        sugerencias = lista ?? .vacia
        sugiriendo = false
    }

    // MARK: Cartelera para los filtros y los precios

    /// Pide la cartelera una vez para saber qué ciudades ofrecer en los filtros y los precios finales. Un fallo no molesta.
    func cargarCartelera(api: ApiComprador) async {
        if !ciudades.isEmpty && !catalogo.isEmpty { return }
        guard let lista = try? await api.eventos(limite: 40) else { return }
        registrarCartelera(lista)
    }

    private func registrarCartelera(_ lista: [EventoCatalogo]) {
        if ciudades.isEmpty { ciudades = CompradorLogica.ciudadesPresentes(lista) }
        for evento in lista { catalogo[evento.id] = evento }
        carteleraRegistrada += 1
    }

    /// Cuántas veces se registró la cartelera: la pantalla lo lee para volver a dibujar «Más en cartelera» al llegar.
    private(set) var carteleraRegistrada = 0

    /// Eventos de la cartelera que NO están en `lista`, por fecha: llenan el espacio de iPad cuando hay pocos resultados.
    func sugerenciasDeCartelera(excluyendo lista: [EventoCatalogo]) -> [EventoCatalogo] {
        _ = carteleraRegistrada
        let ordenados: [EventoCatalogo] = catalogo.values.sorted { (a: EventoCatalogo, b: EventoCatalogo) -> Bool in
            let fechaA: String = a.startsAt ?? ""
            let fechaB: String = b.startsAt ?? ""
            return fechaA == fechaB ? a.title < b.title : fechaA < fechaB
        }
        return SugerenciasRonda8.de(
            catalogo: ordenados,
            excluyendoIds: Set(lista.map { (e: EventoCatalogo) -> String in e.id }),
            excluyendoTitulos: Set(lista.map { (e: EventoCatalogo) -> String in e.title })
        )
    }
}

@MainActor
struct BuscarView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var modelo = BuscarModelo()
    @State private var texto = ""
    @State private var categoria: String?
    @State private var filtros = CompradorFiltros()
    @State private var verFiltros = false
    @State private var recientes: [String] = CompradorRecientes.leer()
    /// Las pantallas abiertas desde Buscar (evento, artista). Con ruta propia las sugerencias también pueden abrirlas.
    @State private var ruta = NavigationPath()
    /// La frase que ya se mandó; `nil` si no se ha mandado ninguna (o se borró el campo).
    @State private var fraseEnviada: String?
    /// Sube con cada envío: reinicia la tarea de búsqueda aunque la frase sea la misma.
    @State private var envio = 0
    /// El campo tiene el teclado (para «Cancelar» y el borde de foco).
    @FocusState private var campoEnfocado: Bool

    init() {}

    /// Cambia cuando hay que buscar de nuevo: otro envío, otra categoría o filtros puestos o quitados. Escribir NO lo
    /// cambia: se busca al mandar, no en cada letra (el servidor limita las búsquedas inteligentes).
    private var claveBusqueda: String {
        // Con una frase mandada los filtros se aplican aquí, sobre lo que ya llegó: cambiarlos NO vuelve a llamar al servidor.
        let conFiltros: Bool = fraseEnviada == nil && filtros.activos > 0
        return String(envio) + "|" + (categoria ?? "") + "|" + (conFiltros ? "f" : "")
    }

    private var escrito: String { BuscarLogica.consultaLimpia(texto) }

    /// Hay texto que todavía no se manda: se enseñan las sugerencias en lugar de los resultados.
    private var escribiendo: Bool {
        !escrito.isEmpty && escrito != (fraseEnviada ?? "")
    }

    /// El campo, fijo arriba, con el mismo ancho legible que el resto de la pestaña.
    private var campoDeBusqueda: some View {
        BuscarCampoView(texto: $texto, enfocado: $campoEnfocado) { enviar(texto) }
            .padding(.horizontal, Esp.margen)
            .padding(.vertical, Esp.s)
            .compradorAnchoLegible()
            .background(piel.fondo)
    }

    /// Teléfono vertical con el sistema v2: Buscar se ve en el sistema v4 (maquetas 10 y 11). iPad y teléfono acostado siguen igual.
    private var usaV4: Bool { piel.v2 && V4InicioContenido.aplica(ancho: medidas.ancho) }

    var body: some View {
        NavigationStack(path: $ruta) {
            raiz
                .toolbar(.hidden, for: .navigationBar)
                .navigationDestination(for: CarteleraDestino.self) { (destino: CarteleraDestino) in
                    CarteleraDestinoVista(destino: destino)
                }
                .sheet(isPresented: $verFiltros) {
                    CompradorHojaFiltros(filtros: $filtros, ciudades: modelo.ciudades)
                }
        }
        .task(id: claveBusqueda) { await buscarAhora() }
        .task { await modelo.cargarCartelera(api: sesion.comprador) }
        .task(id: texto) {
            await modelo.sugerir(texto, enviada: fraseEnviada, api: sesion.comprador)
        }
        .onChange(of: texto) { (_: String, nuevo: String) in
            if BuscarLogica.consultaLimpia(nuevo).isEmpty {
                // Borrar el campo vuelve al reposo (o a la categoría y los filtros que siguen puestos).
                if fraseEnviada != nil {
                    fraseEnviada = nil
                    envio += 1
                }
            } else if categoria != nil {
                // Escribir saca de la categoría: la búsqueda por texto manda.
                categoria = nil
            }
        }
        .onChange(of: categoria) { (_: String?, nueva: String?) in
            // Elegir una categoría vacía el texto: se busca por una cosa o por la otra.
            if nueva != nil && !texto.isEmpty { texto = "" }
        }
        .onChange(of: modelo.fase) { (_: BuscarModelo.Fase, nueva: BuscarModelo.Fase) in
            anunciar(nueva)
        }
        .sensoryFeedback(.selection, trigger: filtros)
    }

    @ViewBuilder
    private var raiz: some View {
        if usaV4 {
            raizV4
        } else {
            raizDeSiempre
        }
    }

    /// La pantalla de siempre (iPad, teléfono acostado y el sistema anterior).
    private var raizDeSiempre: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                // Sin título «BUSCAR»: la barra de búsqueda de arriba ya lo dice (COMP-R3-05). Solo la pista, y solo en reposo.
                if modelo.fase == .reposo && !escribiendo {
                    // Un renglón de ayuda que se lee: letra de cuerpo y tinta secundaria del sistema (antes gris diminuto, captura buscar).
                    Text("Escribe como hablas: «rock este fin en CDMX, menos de $800»")
                        .btRol(BtLetra.callout)
                        .foregroundStyle(piel.bt.text2)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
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
        // Campo propio arriba (una sola equis, «Cancelar» como texto: COMP-R3-05 y COMP-R5-02). Sin barra de navegación,
        // como Inicio y Boletos: lo que se desplaza no pasa por debajo del reloj.
        .safeAreaInset(edge: .top, spacing: 0) { campoDeBusqueda }
        .scrimBarraEstado()
    }

    // MARK: Acciones

    private func buscarAhora() async {
        if let frase = fraseEnviada {
            await modelo.buscarFrase(frase, api: sesion.comprador, sesionId: BuscarInteligenteLogica.sesionId())
        } else {
            await modelo.mostrarCartelera(
                categoria: categoria, conFiltros: filtros.activos > 0, api: sesion.comprador
            )
        }
    }

    /// Manda la búsqueda: guarda la frase en recientes y reinicia la tarea que la pide.
    private func enviar(_ frase: String) {
        let limpia: String = BuscarLogica.consultaLimpia(frase)
        guard !limpia.isEmpty else { return }
        texto = limpia
        guardarReciente(limpia)
        fraseEnviada = limpia
        envio += 1
    }

    /// Quita lo que dice un chip y busca de nuevo con lo que queda. Sin nada que buscar, regresa al reposo.
    private func quitar(_ chip: ChipBusqueda, de busqueda: BusquedaEntendida) {
        Haptica.toque(.light)
        let frase: String = BuscarInteligenteLogica.fraseSinChip(chip, en: busqueda)
        if frase.isEmpty {
            texto = ""
        } else {
            enviar(frase)
        }
    }

    private func abrir(_ destino: CarteleraDestino, recordando titulo: String) {
        guardarReciente(titulo)
        ruta.append(destino)
    }

    private func elegirCiudad(_ ciudad: SugerenciaCiudad) {
        // La ciudad es un filtro (como en la hoja de Filtros): sin texto se trae la cartelera y se filtra por ella.
        texto = ""
        filtros.ciudad = ciudad.title
    }

    private func guardarReciente(_ valor: String) {
        let limpio: String = BuscarLogica.consultaLimpia(valor)
        guard !limpio.isEmpty else { return }
        recientes = CompradorRecientes.guardar(limpio)
    }

    /// VoiceOver: dice qué entendió y cuántos resultados hay, sin que la persona tenga que buscarlo.
    private func anunciar(_ fase: BuscarModelo.Fase) {
        switch fase {
        case .entendida(let busqueda):
            let cuantos: Int = CompradorLogica.aplicarFiltros(busqueda.resultados, filtros, ahora: Date()).count
            AccessibilityNotification.Announcement(
                BuscarInteligenteLogica.anuncio(chips: busqueda.chips, cantidad: cuantos)
            ).post()
        case .resultados(let lista) where fraseEnviada != nil:
            let cuantos: Int = CompradorLogica.aplicarFiltros(lista, filtros, ahora: Date()).count
            AccessibilityNotification.Announcement(
                BuscarInteligenteLogica.anuncio(chips: [], cantidad: cuantos)
            ).post()
        default:
            break
        }
    }

    /// «Quitar filtros»; `nil` cuando no hay ninguno puesto.
    private var quitarFiltros: (() -> Void)? {
        if filtros.activos == 0 { return nil }
        return { filtros = CompradorFiltros() }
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
        if escribiendo {
            panelDeSugerencias
        } else {
            switch modelo.fase {
            case .reposo:
                reposo
            case .buscando:
                buscando
            case .fallo(let mensaje, let sinSenal):
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await buscarAhora() }
                })
            case .resultados(let lista):
                resultados(CompradorLogica.aplicarFiltros(lista, filtros, ahora: Date()), sinFiltrar: lista.count)
            case .entendida(let busqueda):
                entendida(busqueda)
            }
        }
    }

    /// Cargando: esqueleto y, si se espera a la búsqueda inteligente, lo que se está haciendo.
    private var buscando: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            if fraseEnviada != nil {
                Text("Entendiendo tu búsqueda…")
                    .font(Tipo.secundarioSemi)
                    .foregroundStyle(piel.tintaSuave)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            EsqueletoLista(filas: 4, alto: 124)
        }
        // Contenedor con identificador: así el capturador ve el «Cargando» de Buscar sin tocar `EsqueletoLista` (Comun).
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(CargandoRonda8.buscar)
    }

    private var panelDeSugerencias: some View {
        BuscarSugerenciasPanel(
            escrito: escrito,
            sugerencias: modelo.sugerencias,
            cargando: modelo.sugiriendo,
            alBuscar: { enviar(texto) },
            alAbrirArtista: { (artista: SugerenciaArtista) in abrir(.artista(artista.slug), recordando: artista.name) },
            alAbrirEvento: { (evento: SugerenciaEvento) in abrir(.evento(evento.slug), recordando: evento.title) },
            alElegirRecinto: { (recinto: SugerenciaRecinto) in enviar(recinto.title) },
            alElegirCiudad: { (ciudad: SugerenciaCiudad) in elegirCiudad(ciudad) }
        )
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
                    frasesTocables(recientes, icono: "clock.arrow.circlepath", color: nil)
                }
            }
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Prueba buscando")
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                frasesTocables(BuscarLogica.ejemplosDeFrase, icono: "sparkles", color: BtAccion.marca)
            }
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Búsquedas populares")
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                CompradorFlujo {
                    ForEach(BuscarLogica.populares, id: \.self) { (popular: String) in
                        ChipBT(titulo: popular, icono: "magnifyingglass") {
                            enviar(popular)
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

    /// Frases que se tocan para buscar (ejemplos y recientes). Con letra grande se escriben enteras, sin «…» al final
    /// (COMP-R4-08 / R5-02): `GrupoBT` corta el título a 2 renglones.
    @ViewBuilder
    private func frasesTocables(_ frases: [String], icono: String, color: Color?) -> some View {
        if Adaptable.esLetraGrande(tamanoLetra) {
            GrupoFrasesCompletasBT(frases: frases, icono: icono, colorIcono: color) { (frase: String) in
                enviar(frase)
            }
        } else {
            GrupoBT(filas: frases.map { (frase: String) -> DatosFila in
                DatosFila(titulo: frase, icono: icono, chevron: false, colorIcono: color, accion: { enviar(frase) })
            })
        }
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
                    color: BtAccion.marca,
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
                CarteleraLista(eventos: lista, columnas: CompradorMedidas.columnasDeResultados(panel: medidas.ancho, cuantos: lista.count))
                masEnCartelera(excluyendo: lista)
            }
        }
    }

    /// En iPad, con pocos resultados, el resto de la pantalla no queda negro: más eventos de la cartelera (COMP-R6-01).
    @ViewBuilder
    private func masEnCartelera(excluyendo lista: [EventoCatalogo]) -> some View {
        let sugeridos: [EventoCatalogo] = modelo.sugerenciasDeCartelera(excluyendo: lista)
        if SugerenciasRonda8.seMuestran(anchoPanel: medidas.ancho, propios: lista.count, sugerencias: sugeridos.count) {
            Text("MÁS EN CARTELERA")
                .font(Tipografia.texto(TabletaRonda8.apoyo(ancho: medidas.ancho), .bold))
                .foregroundStyle(piel.tintaSuave)
                .padding(.top, Esp.m)
                .accessibilityAddTraits(.isHeader)
            CarteleraLista(eventos: sugeridos, columnas: CompradorMedidas.columnas(panel: medidas.ancho))
        }
    }

    /// Lo que entendió la búsqueda inteligente: sus chips (que se quitan), los resultados y, si no hay nada exacto,
    /// los parecidos.
    @ViewBuilder
    private func entendida(_ busqueda: BusquedaEntendida) -> some View {
        let filtradas: [EventoCatalogo] = CompradorLogica.aplicarFiltros(busqueda.resultados, filtros, ahora: Date())
        VStack(alignment: .leading, spacing: Esp.m) {
            BuscarChipsEntendidos(chips: busqueda.chips) { (chip: ChipBusqueda) in
                quitar(chip, de: busqueda)
            }
            .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
            if !filtradas.isEmpty {
                cabeceraDeResultados(
                    titulo: BuscarLogica.tituloResultados(texto: texto, categoria: categoria),
                    cuantos: BuscarLogica.textoResultados(filtradas.count)
                )
                CarteleraLista(eventos: filtradas, columnas: CompradorMedidas.columnasDeResultados(panel: medidas.ancho, cuantos: filtradas.count))
                masEnCartelera(excluyendo: filtradas)
            } else {
                let soloParecidos: Bool = busqueda.resultados.isEmpty && !busqueda.alternativas.isEmpty
                EstadoVacioView(
                    icono: "calendar.badge.exclamationmark",
                    titulo: !busqueda.resultados.isEmpty && filtros.activos > 0
                        ? "Ningún evento con esos filtros"
                        : (soloParecidos
                            ? BuscarLogica.mensajeSoloParecidos(texto: texto)
                            : BuscarLogica.mensajeSinResultados(texto: texto, categoria: categoria)),
                    detalle: !busqueda.resultados.isEmpty && filtros.activos > 0
                        ? "Quita un filtro o prueba con otra fecha."
                        : (soloParecidos
                            ? "Mira los eventos parecidos de abajo."
                            : (busqueda.chips.isEmpty
                                ? "Prueba con otra palabra, una ciudad o una categoría."
                                : "Quita alguno de los filtros de arriba o prueba con otras palabras.")),
                    color: BtAccion.marca,
                    accionTitulo: quitarFiltros == nil ? nil : "Quitar filtros",
                    accion: quitarFiltros
                )
                if busqueda.resultados.isEmpty && !busqueda.alternativas.isEmpty {
                    Text("Esto hay cerca")
                        .font(Tipo.cuerpoNegrita)
                        .foregroundStyle(piel.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    CarteleraLista(
                        eventos: busqueda.alternativas,
                        columnas: CompradorMedidas.columnasDeResultados(panel: medidas.ancho, cuantos: busqueda.alternativas.count)
                    )
                }
            }
        }
    }
}

// MARK: Buscar en el sistema v4 (maquetas 10 y 11)

/// Solo la presentación del iPhone vertical: la búsqueda (inteligente con su caída a la normal), las sugerencias, los filtros, los
/// recientes, los anuncios de VoiceOver y las rutas son los de arriba, sin cambios.
extension BuscarView {
    fileprivate var raizV4: some View {
        let c: V4Colores = piel.v4
        return ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                cuerpoV4(c)
            }
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background(c.bg.ignoresSafeArea())
        // El título, el campo y los filtros quedan fijos arriba: lo que se desliza no pasa por debajo del reloj.
        .safeAreaInset(edge: .top, spacing: 0) { cabeceraV4(c) }
        .v4ScrimBarraEstado()
        .environment(\.v4Tinte, V4Tinte(oscuro: c.oscuro))
    }

    // MARK: Cabecera fija

    private func cabeceraV4(_ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            // Con el teclado el título cede su lugar: el campo y lo que sugiere necesitan el espacio.
            if !campoEnfocado {
                Text("Buscar")
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .padding(.horizontal, V4Espacio.margen)
                    .accessibilityAddTraits(.isHeader)
            }
            V4BuscarCampo(texto: $texto, enfocado: $campoEnfocado) { enviar(texto) }
                .padding(.horizontal, V4Espacio.margen)
            if !escribiendo {
                V4BarraDeFiltros(
                    cantidad: filtros.activos,
                    puestos: filtrosPuestosV4,
                    entendidos: entendidosV4,
                    alAbrir: { verFiltros = true },
                    alQuitarTodo: {
                        filtros = CompradorFiltros()
                        categoria = nil
                    }
                )
            }
        }
        .padding(.top, V4Espacio.s2)
        .padding(.bottom, V4Espacio.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(c.bg)
        .animation(.easeOut(duration: 0.15), value: campoEnfocado)
    }

    /// Cada filtro puesto (fecha, precio, ciudad) y la categoría elegida, con su × (tocar el chip lo quita; el botón «Filtros» los cambia).
    private var filtrosPuestosV4: [V4FiltroPuesto] {
        var lista: [V4FiltroPuesto] = []
        if filtros.fecha != .cualquiera {
            lista.append(
                V4FiltroPuesto(
                    id: "fecha", texto: filtros.fecha.etiqueta,
                    etiquetaAccesible: "Quitar filtro: " + filtros.fecha.etiqueta, pistaAccesible: "Quita este filtro"
                ) { filtros.fecha = .cualquiera })
        }
        if filtros.precio != .cualquiera {
            lista.append(
                V4FiltroPuesto(
                    id: "precio", texto: filtros.precio.etiqueta,
                    etiquetaAccesible: "Quitar filtro: " + filtros.precio.etiqueta, pistaAccesible: "Quita este filtro"
                ) { filtros.precio = .cualquiera })
        }
        if let ciudad = filtros.ciudad {
            lista.append(
                V4FiltroPuesto(
                    id: "ciudad", texto: ciudad,
                    etiquetaAccesible: "Quitar filtro: " + ciudad, pistaAccesible: "Quita este filtro"
                ) { filtros.ciudad = nil })
        }
        if let elegida = categoria {
            let nombre: String = CategoriaEvento.nombre(elegida)
            lista.append(
                V4FiltroPuesto(
                    id: "categoria", texto: nombre,
                    etiquetaAccesible: "Quitar categoría: " + nombre, pistaAccesible: "Quita la categoría"
                ) { categoria = nil })
        }
        return lista
    }

    /// Lo que la búsqueda entendió de la frase, con su × (quitarlo vuelve a buscar con lo que queda).
    private var entendidosV4: [V4FiltroPuesto] {
        guard case .entendida(let busqueda) = modelo.fase else { return [] }
        return busqueda.chips.map { (chip: ChipBusqueda) -> V4FiltroPuesto in
            V4FiltroPuesto(
                id: chip.id, texto: chip.texto,
                etiquetaAccesible: chip.etiquetaAccesible, pistaAccesible: chip.pistaAccesible
            ) { quitar(chip, de: busqueda) }
        }
    }

    // MARK: Cuerpo

    @ViewBuilder
    private func cuerpoV4(_ c: V4Colores) -> some View {
        if escribiendo {
            V4BuscarSugerencias(
                escrito: escrito,
                sugerencias: modelo.sugerencias,
                cargando: modelo.sugiriendo,
                alBuscar: { enviar(texto) },
                alAbrirArtista: { (artista: SugerenciaArtista) in abrir(.artista(artista.slug), recordando: artista.name) },
                alAbrirEvento: { (evento: SugerenciaEvento) in abrir(.evento(evento.slug), recordando: evento.title) },
                alElegirRecinto: { (recinto: SugerenciaRecinto) in enviar(recinto.title) },
                alElegirCiudad: { (ciudad: SugerenciaCiudad) in elegirCiudad(ciudad) }
            )
            .padding(.horizontal, V4Espacio.margen)
        } else {
            switch modelo.fase {
            case .reposo:
                reposoV4(c)
            case .buscando:
                buscandoV4(c)
            case .fallo(let mensaje, let sinSenal):
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await buscarAhora() }
                })
                .padding(.horizontal, V4Espacio.margen)
            case .resultados(let lista):
                resultadosV4(CompradorLogica.aplicarFiltros(lista, filtros, ahora: Date()), sinFiltrar: lista.count, c)
            case .entendida(let busqueda):
                entendidaV4(busqueda, c)
            }
        }
    }

    /// Lo que se ofrece sin buscar: la pista, lo reciente, lo popular, las categorías y frases de prueba.
    private func reposoV4(_ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Escribe como hablas:")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx3)
                Text("rock este fin en CDMX, menos de $800")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, V4Espacio.margen)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Escribe como hablas: «rock este fin en CDMX, menos de $800»")
            if !recientes.isEmpty {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    V4TituloSeccion(titulo: "Recientes", accionTitulo: "Borrar") {
                        CompradorRecientes.borrar()
                        recientes = []
                    }
                    V4FrasesBuscar(frases: recientes, tipo: .recientes) { (frase: String) in enviar(frase) }
                }
                .padding(.horizontal, V4Espacio.margen)
            }
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4TituloSeccion(titulo: "Búsquedas populares")
                CompradorFlujo {
                    ForEach(BuscarLogica.populares, id: \.self) { (popular: String) in
                        V4ChipPopular(texto: popular) { enviar(popular) }
                    }
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                V4TituloSeccion(titulo: "Busca por categoría")
                    .padding(.horizontal, V4Espacio.margen)
                categoriasV4
            }
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                V4TituloSeccion(titulo: "Prueba buscando")
                V4FrasesBuscar(frases: BuscarLogica.ejemplosDeFrase, tipo: .ejemplos) { (frase: String) in enviar(frase) }
            }
            .padding(.horizontal, V4Espacio.margen)
        }
    }

    private var categoriasV4: some View {
        V4CategoriasBuscar(
            items: BuscarLogica.categoriasSugeridas.map { (clave: String) -> V4CategoriaItem in
                V4CategoriaItem(clave: clave, modulo: V4Catalogos.categoria(clave))
            },
            seleccion: $categoria
        )
    }

    /// Cargando: esqueleto y, si se espera a la búsqueda inteligente, lo que se está haciendo.
    private func buscandoV4(_ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            if fraseEnviada != nil {
                Text("Entendiendo tu búsqueda…")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx2)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            EsqueletoLista(filas: 4, alto: 134)
        }
        .padding(.horizontal, V4Espacio.margen)
        // Contenedor con identificador: así el capturador ve el «Cargando» de Buscar sin tocar `EsqueletoLista` (Comun).
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(CargandoRonda8.buscar)
    }

    // MARK: Resultados

    /// Lo que se buscó y cuántos hay, en una línea; con letra grande, uno debajo del otro (nada se corta).
    private func cabeceraV4Resultados(titulo: String, cuantos: String, _ c: V4Colores) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                Spacer(minLength: V4Espacio.s3)
                Text(cuantos)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx3)
                    .lineLimit(1)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                Text(cuantos)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx3)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder
    private func resultadosV4(_ lista: [EventoCatalogo], sinFiltrar: Int, _ c: V4Colores) -> some View {
        if lista.isEmpty {
            sinResultadosV4(
                titulo: sinFiltrar > 0 && filtros.activos > 0
                    ? "Ningún evento con esos filtros"
                    : BuscarLogica.mensajeSinResultados(texto: texto, categoria: categoria),
                detalle: sinFiltrar > 0 && filtros.activos > 0
                    ? "Quita un filtro o prueba con otra fecha."
                    : "Prueba con otra palabra, una ciudad o una categoría.",
                c
            )
        } else {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                cabeceraV4Resultados(
                    titulo: BuscarLogica.tituloResultados(texto: texto, categoria: categoria),
                    cuantos: BuscarLogica.textoResultados(lista.count), c
                )
                V4ListaDeResultados(eventos: lista)
            }
            .padding(.horizontal, V4Espacio.margen)
        }
    }

    /// Sin nada que enseñar: una frase y una acción; con los filtros quitados, las categorías para seguir.
    private func sinResultadosV4(titulo: String, detalle: String, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            V4Vacio(
                glifo: "magnifying-glass", titulo: titulo, detalle: detalle,
                accionTitulo: quitarFiltros == nil ? nil : "Quitar filtros", accion: quitarFiltros
            )
            .padding(.horizontal, V4Espacio.margen)
            if filtros.activos == 0 {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    V4TituloSeccion(titulo: "Busca por categoría")
                        .padding(.horizontal, V4Espacio.margen)
                    categoriasV4
                }
            }
        }
    }

    /// Lo que entendió la búsqueda inteligente (sus chips van arriba, junto a los filtros), los resultados y, si no hay nada exacto,
    /// los parecidos.
    @ViewBuilder
    private func entendidaV4(_ busqueda: BusquedaEntendida, _ c: V4Colores) -> some View {
        let filtradas: [EventoCatalogo] = CompradorLogica.aplicarFiltros(busqueda.resultados, filtros, ahora: Date())
        if !filtradas.isEmpty {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                cabeceraV4Resultados(
                    titulo: BuscarLogica.tituloResultados(texto: texto, categoria: categoria),
                    cuantos: BuscarLogica.textoResultados(filtradas.count), c
                )
                V4ListaDeResultados(eventos: filtradas)
            }
            .padding(.horizontal, V4Espacio.margen)
        } else {
            let soloParecidos: Bool = busqueda.resultados.isEmpty && !busqueda.alternativas.isEmpty
            VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                sinResultadosV4(
                    titulo: !busqueda.resultados.isEmpty && filtros.activos > 0
                        ? "Ningún evento con esos filtros"
                        : (soloParecidos
                            ? BuscarLogica.mensajeSoloParecidos(texto: texto)
                            : BuscarLogica.mensajeSinResultados(texto: texto, categoria: categoria)),
                    detalle: !busqueda.resultados.isEmpty && filtros.activos > 0
                        ? "Quita un filtro o prueba con otra fecha."
                        : (soloParecidos
                            ? "Mira los eventos parecidos de abajo."
                            : (busqueda.chips.isEmpty
                                ? "Prueba con otra palabra, una ciudad o una categoría."
                                : "Quita alguno de los filtros de arriba o prueba con otras palabras.")),
                    c
                )
                if soloParecidos {
                    VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                        V4TituloSeccion(titulo: "Esto hay cerca")
                        V4ListaDeResultados(eventos: busqueda.alternativas)
                    }
                    .padding(.horizontal, V4Espacio.margen)
                }
            }
        }
    }
}
