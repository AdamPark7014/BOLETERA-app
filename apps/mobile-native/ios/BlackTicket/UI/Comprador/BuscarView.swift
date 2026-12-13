import Observation
import SwiftUI

/// Búsqueda de eventos. `GET discovery/events?q=` busca en título, recinto, ciudad y género.
/// Los atajos por categoría piden la cartelera y filtran aquí (el API no filtra por categoría con `q`).
@MainActor
@Observable
final class BuscarModelo {

    enum Fase: Equatable {
        /// Nada que buscar todavía: se enseñan los atajos.
        case reposo
        case buscando
        case resultados([EventoCatalogo])
        case fallo(mensaje: String, sinSenal: Bool)
    }

    private(set) var fase: Fase = .reposo

    /// Lanza una búsqueda. Con texto espera la pausa del teclado; si la tarea se cancela (llegó otra
    /// tecla) sale sin tocar nada, así una respuesta vieja nunca pisa a una nueva.
    func buscar(texto: String, categoria: String?, api: ApiComprador) async {
        let limpio = BuscarLogica.consultaLimpia(texto)
        if !BuscarLogica.hayBusqueda(texto: texto, categoria: categoria) {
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
        } catch {
            if esCancelacion(error) || Task.isCancelled { return }
            fase = .fallo(
                mensaje: mensajeDe(error),
                sinSenal: (error as? ApiError)?.esSinSenal ?? false
            )
        }
    }
}

@MainActor
struct BuscarView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @State private var modelo = BuscarModelo()
    @State private var texto = ""
    @State private var categoria: String?

    init() {}

    /// Cambia cuando cambia lo que se busca: reinicia la tarea (y con ella la pausa).
    private var claveBusqueda: String {
        texto + "|" + (categoria ?? "")
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    EncabezadoPantalla(titulo: "Buscar", subtitulo: "Evento, recinto, ciudad o género")
                    cuerpo
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 28)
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
            .navigationDestination(for: CarteleraDestino.self) { (destino: CarteleraDestino) in
                CarteleraDestinoVista(destino: destino)
            }
        }
        .task(id: claveBusqueda) {
            await modelo.buscar(texto: texto, categoria: categoria, api: sesion.comprador)
        }
        .onChange(of: texto) { (_: String, nuevo: String) in
            // Escribir saca de la categoría: la búsqueda por texto manda.
            if !BuscarLogica.consultaLimpia(nuevo).isEmpty { categoria = nil }
        }
        .onChange(of: categoria) { (_: String?, nueva: String?) in
            // Elegir una categoría vacía el texto: se busca por una cosa o por la otra.
            if nueva != nil && !texto.isEmpty { texto = "" }
        }
    }

    // MARK: Contenido

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.fase {
        case .reposo:
            atajos
        case .buscando:
            EstadoCargandoView(texto: "Buscando…")
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                Task { await modelo.buscar(texto: texto, categoria: categoria, api: sesion.comprador) }
            })
        case .resultados(let lista):
            resultados(lista)
        }
    }

    private var atajos: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Busca por categoría")
                .font(Tipografia.texto(15, .semibold))
                .foregroundStyle(piel.tintaSuave)
            CarteleraChips(
                categorias: BuscarLogica.categoriasSugeridas,
                seleccion: $categoria,
                incluirTodo: false
            )
            EstadoVacioView(
                icono: "magnifyingglass",
                titulo: "¿Qué quieres ver?",
                detalle: "Escribe el nombre de un evento, un recinto o una ciudad, o elige una categoría.",
                color: ColorModulo.oro
            )
        }
    }

    @ViewBuilder
    private func resultados(_ lista: [EventoCatalogo]) -> some View {
        if lista.isEmpty {
            VStack(alignment: .leading, spacing: 14) {
                EstadoVacioView(
                    icono: "calendar.badge.exclamationmark",
                    titulo: BuscarLogica.mensajeSinResultados(texto: texto, categoria: categoria),
                    detalle: "Prueba con otra palabra, una ciudad o una categoría.",
                    color: ColorModulo.ambar
                )
                CarteleraChips(
                    categorias: BuscarLogica.categoriasSugeridas,
                    seleccion: $categoria,
                    incluirTodo: false
                )
            }
        } else {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text(BuscarLogica.tituloResultados(texto: texto, categoria: categoria))
                        .font(Tipografia.texto(15, .bold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(1)
                    Spacer()
                    Text(BuscarLogica.textoResultados(lista.count))
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                }
                CarteleraLista(eventos: lista)
            }
        }
    }
}
