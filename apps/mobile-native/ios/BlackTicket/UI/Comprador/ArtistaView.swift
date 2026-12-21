import Observation
import SwiftUI

/// Página de un artista: foto, género, biografía, enlaces y sus próximas fechas.
/// `GET discovery/artists/{slug}` (público). Port de Android: `ArtistScreen.kt`.
@MainActor
@Observable
final class ArtistaModelo {

    private(set) var estado: EstadoCarga<PerfilArtista> = .inicial
    @ObservationIgnored private var cargando = false

    func cargarSiHaceFalta(slug: String, api: ApiComprador) async {
        if estado.valor == nil { await cargar(slug: slug, api: api) }
    }

    func cargar(slug: String, api: ApiComprador) async {
        if cargando { return }
        cargando = true
        defer { cargando = false }
        if estado.valor == nil { estado = .cargando }
        do {
            let perfil = try await api.artista(slug: slug)
            estado = .listo(perfil)
        } catch {
            if esCancelacion(error) { return }
            // Con datos en pantalla, un refresco fallido no los borra.
            if estado.valor != nil { return }
            if let fallo = error as? ApiError, fallo.codigo == 404 {
                estado = .fallo(mensaje: "No encontramos a este artista.", sinSenal: false)
            } else {
                estado = .desde(error)
            }
        }
    }
}

@MainActor
struct ArtistaView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @State private var modelo = ArtistaModelo()
    let slug: String

    init(slug: String) {
        self.slug = slug
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                cuerpo
            }
            // Columna centrada de 720 pt: en iPad y en iPhone acostado no se estira de lado a lado.
            .compradorAnchoLegible(Adaptable.anchoPanel)
            .padding(Esp.margen)
            .padding(.bottom, Esp.l)
        }
        .refreshable { await modelo.cargar(slug: slug, api: sesion.comprador) }
        .background(piel.fondo.ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("Artista")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .task { await modelo.cargarSiHaceFalta(slug: slug, api: sesion.comprador) }
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            VStack(alignment: .leading, spacing: Esp.m) {
                Esqueleto(ancho: nil, alto: 220, radio: Radio.tarjeta)
                Esqueleto(ancho: 200, alto: 28, radio: 8)
                Esqueleto(ancho: nil, alto: 14, radio: 6)
                Esqueleto(ancho: nil, alto: 14, radio: 6)
                EsqueletoLista(filas: 2, alto: 96)
            }
            .accessibilityLabel("Cargando al artista")
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                Task { await modelo.cargar(slug: slug, api: sesion.comprador) }
            })
        case .listo(let perfil):
            ArtistaContenido(perfil: perfil)
        }
    }
}

/// El artista ya cargado.
struct ArtistaContenido: View {
    @Environment(\.piel) private var piel
    let perfil: PerfilArtista

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            foto
            encabezado
            ArtistaEnlaces(perfil: perfil)
            fechas
        }
    }

    @ViewBuilder
    private var foto: some View {
        if let url = enlaceSeguro(perfil.image) ?? Configuracion.urlImagen(perfil.image) {
            Color.clear
                .frame(maxWidth: .infinity)
                .frame(height: 240)
                .overlay {
                    CarteleraCartel(url: url, categoria: "MUSIC", id: perfil.slug)
                }
                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                .accessibilityLabel("Foto de \(perfil.name)")
        }
    }

    private var encabezado: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(perfil.name.uppercased())
                .font(Tipografia.titulo(34))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.leading)
                .accessibilityAddTraits(.isHeader)
            if let genero = perfil.genre, !genero.isEmpty {
                Insignia(texto: genero, color: BtAccion.marca, tamano: 13)
            }
            // «Seguir»: te avisamos cuando anuncie fechas nuevas (como en la web). Con el id que trae la página del artista.
            BotonSeguir(tipo: .artista, objetivoId: perfil.id, nombre: perfil.name)
            if let bio = perfil.bio, !bio.isEmpty {
                Text(bio)
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var fechas: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Próximas fechas".uppercased())
                .font(Tipografia.titulo(22))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            if perfil.events.isEmpty {
                EstadoVacioView(
                    icono: "calendar.badge.clock",
                    titulo: "Sin fechas por ahora",
                    detalle: "Cuando anuncie una fecha, aparecerá aquí.",
                    color: BtAccion.marca
                )
                .tarjeta(piel)
            } else {
                VStack(spacing: 12) {
                    ForEach(perfil.events, id: \.id) { (evento: EventoCatalogo) in
                        NavigationLink {
                            EventoDetalleView(slug: evento.slug)
                        } label: {
                            CarteleraTarjeta(evento: evento)
                        }
                        .buttonStyle(EstiloPresionado())
                    }
                }
                if perfil.truncated {
                    Text("Mostramos las primeras \(perfil.events.count) fechas.")
                        .font(Tipografia.texto(12))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
        }
    }
}

/// Sitio web, Instagram y Spotify; solo los que existen y son http(s).
struct ArtistaEnlaces: View {
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL
    @State private var sinApp = false
    let perfil: PerfilArtista

    private var enlaces: [ArtistaEnlace] {
        var lista: [ArtistaEnlace] = []
        if let url = enlaceSeguro(perfil.website) {
            lista.append(ArtistaEnlace(titulo: "Sitio web", icono: "globe", color: BtAccion.marca, url: url))
        }
        if let url = enlaceSeguro(perfil.instagram) {
            lista.append(ArtistaEnlace(titulo: "Instagram", icono: "camera.fill", color: BtAccion.marca, url: url))
        }
        if let url = enlaceSeguro(perfil.spotify) {
            lista.append(ArtistaEnlace(titulo: "Spotify", icono: "music.note", color: BtAccion.marca, url: url))
        }
        return lista
    }

    var body: some View {
        let lista: [ArtistaEnlace] = enlaces
        if !lista.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(lista, id: \.titulo) { (enlace: ArtistaEnlace) in
                            Button {
                                abrirURL(enlace.url) { (aceptado: Bool) in
                                    sinApp = !aceptado
                                }
                            } label: {
                                HStack(spacing: 6) {
                                    IconoBT(enlace.icono, tam: 15)
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundStyle(enlace.color)
                                    Text(enlace.titulo)
                                        .font(Tipografia.texto(14, .semibold))
                                        .foregroundStyle(piel.tinta)
                                }
                                .padding(.horizontal, 14)
                                .frame(minHeight: 44)
                                .background(piel.superficie, in: Capsule())
                                .overlay(Capsule().stroke(piel.borde, lineWidth: 1))
                            }
                            .buttonStyle(EstiloPresionado())
                        }
                    }
                }
                if sinApp {
                    BannerAviso(texto: "No encontramos una app para abrir ese enlace.", tipo: .aviso, tamano: 13)
                }
            }
        }
    }
}

struct ArtistaEnlace {
    let titulo: String
    let icono: String
    let color: Color
    let url: URL
}
