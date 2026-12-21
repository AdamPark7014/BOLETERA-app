import Observation
import SwiftUI

// Seguir artistas y recintos y la pantalla «Siguiendo» del Perfil (paridad con la tienda web y con Android). La regla de negocio es
// del API (`me/follows`, `me/sale-alerts`); aquí solo se pide, se lee y se muestra. Gemelo de `ui/comprador/Seguir.kt`.

/// «Seguir» / «Siguiendo»: una píldora de 48 pt con el número de seguidores al lado. `objetivoId` `nil` (todavía no se sabe el id)
/// la deja apagada. Un fallo se dice debajo, en español, sin tirar la pantalla.
@MainActor
struct BotonSeguir: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @State private var modelo = SeguirModelo()
    let tipo: TipoSeguido
    let objetivoId: String?
    let nombre: String

    var body: some View {
        let siguiendo: Bool = modelo.estado.siguiendo
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.mini) {
            HStack(spacing: Esp.s + Esp.mini) {
                Button {
                    guard let objetivoId else { return }
                    Task { await modelo.alternar(tipo, id: objetivoId, api: sesion.comprador) }
                } label: {
                    HStack(spacing: Esp.s) {
                        if modelo.trabajando {
                            ProgressView().controlSize(.small)
                        } else {
                            IconoBT(siguiendo ? "ph_check" : "ph_plus", tam: BtTamano.iconoFila)
                        }
                        Text(ReglasDeSeguir.titulo(siguiendo: siguiendo))
                            .btRol(BtLetra.bodyStrong)
                            .lineLimit(1)
                    }
                    .foregroundStyle(siguiendo ? colores.goldText : colores.text1)
                    .padding(.horizontal, Esp.m)
                    .frame(minHeight: BtTamano.tactilMinimo)
                    .background(siguiendo ? colores.goldWash : Color.clear, in: Capsule())
                    .overlay(Capsule().strokeBorder(siguiendo ? colores.goldDeep : colores.line, lineWidth: 1))
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .disabled(objetivoId == nil || modelo.trabajando)
                .opacity(objetivoId == nil ? 0.5 : 1)
                .accessibilityLabel(ReglasDeSeguir.etiquetaAccesible(siguiendo: siguiendo, nombre: nombre))
                .accessibilityIdentifier(siguiendo ? "seguir.siguiendo" : "seguir.seguir")
                if let seguidores = ReglasDeSeguir.textoDeSeguidores(modelo.estado.seguidores) {
                    Text(seguidores)
                        .btRol(BtLetra.caption)
                        .foregroundStyle(colores.text2)
                        .lineLimit(1)
                }
            }
            if let mensaje = modelo.mensaje {
                Text(mensaje)
                    .btRol(BtLetra.caption)
                    .foregroundStyle(colores.danger)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.updatesFrequently)
            }
        }
        .task(id: (objetivoId ?? "") + tipo.rawValue) {
            guard let objetivoId else { return }
            await modelo.cargar(tipo, id: objetivoId, api: sesion.comprador)
        }
    }
}

/// «Seguir» del recinto de un evento. La ficha del API trae el id del recinto; si el servidor aún no lo manda se busca por su
/// `slug` (`discovery/venues/:slug`), así el botón funciona con las dos versiones.
@MainActor
struct SeguirRecinto: View {
    @Environment(SessionStore.self) private var sesion
    let nombre: String
    let idConocido: String?
    let slug: String?
    @State private var buscado: String?

    var body: some View {
        BotonSeguir(tipo: .recinto, objetivoId: idConocido ?? buscado, nombre: nombre)
            .task(id: slug ?? "") {
                guard idConocido == nil, let slug, !slug.isEmpty else { return }
                buscado = await sesion.comprador.idDeRecinto(slug: slug)
            }
    }
}

// MARK: Siguiendo (Perfil)

/// Lo que carga «Siguiendo»: las próximas fechas de lo que sigues, a quién sigues y los avisos de venta puestos.
@MainActor
@Observable
final class SiguiendoModelo {
    struct Datos: Equatable {
        var fechas: [FechaDeSeguido]
        var seguidos: [Seguido]
        var avisos: [AvisoDeVentaPropio]

        var vacio: Bool { fechas.isEmpty && seguidos.isEmpty && avisos.isEmpty }
    }

    private(set) var estado: EstadoCarga<Datos> = .inicial
    /// Lo último que hay que decirle a la persona (un error al quitar algo).
    private(set) var mensaje: String?
    private(set) var ocupados: Set<String> = []

    func cargar(api: ApiComprador) async {
        if estado.valor == nil { estado = .cargando }
        var ultimoError: Error?
        var fechas: [FechaDeSeguido]?
        var seguidos: [Seguido]?
        var avisos: [AvisoDeVentaPropio]?
        do { fechas = try await api.fechasDeSeguidos() } catch { ultimoError = error }
        do { seguidos = try await api.seguidos() } catch { ultimoError = error }
        do { avisos = try await api.avisosPropios() } catch { ultimoError = error }
        if let ultimoError, esCancelacion(ultimoError) { return }
        // Si nada llegó, es un fallo; si algo llegó, se enseña lo que hay (una de las tres lecturas puede fallar sola).
        if fechas == nil, seguidos == nil, avisos == nil, let ultimoError {
            if estado.valor == nil { estado = .desde(ultimoError) }
            return
        }
        let anterior: Datos? = estado.valor
        estado = .listo(Datos(
            fechas: Array((fechas ?? anterior?.fechas ?? []).prefix(12)),
            seguidos: seguidos ?? anterior?.seguidos ?? [],
            avisos: avisos ?? anterior?.avisos ?? []
        ))
    }

    func dejarDeSeguir(_ seguido: Seguido, api: ApiComprador) async {
        let clave = seguido.tipo.rawValue + ":" + seguido.id
        guard !ocupados.contains(clave), var datos = estado.valor else { return }
        ocupados.insert(clave)
        mensaje = nil
        defer { ocupados.remove(clave) }
        do {
            _ = try await api.dejarDeSeguir(seguido.tipo, id: seguido.id)
            datos.seguidos.removeAll { $0.tipo == seguido.tipo && $0.id == seguido.id }
            // Sus fechas dejan de aparecer ya: la lectura se refresca enseguida.
            datos.fechas.removeAll { $0.porque == seguido.nombre }
            estado = .listo(datos)
            Haptica.toque(.light)
        } catch {
            if esCancelacion(error) { return }
            mensaje = "No pudimos dejar de seguir a \(seguido.nombre). " + mensajeDe(error)
            Haptica.error()
        }
    }

    func quitarAviso(_ aviso: AvisoDeVentaPropio, api: ApiComprador) async {
        let clave = "aviso:" + aviso.eventId
        guard !ocupados.contains(clave), var datos = estado.valor else { return }
        ocupados.insert(clave)
        mensaje = nil
        defer { ocupados.remove(clave) }
        do {
            try await api.quitarAvisoDeVenta(eventId: aviso.eventId)
            datos.avisos.removeAll { $0.eventId == aviso.eventId }
            estado = .listo(datos)
            Haptica.toque(.light)
        } catch {
            if esCancelacion(error) { return }
            mensaje = "No pudimos quitar el aviso. " + mensajeDe(error)
            Haptica.error()
        }
    }

    func ocupado(_ clave: String) -> Bool { ocupados.contains(clave) }
}

/// «Siguiendo»: lo que viene de quienes sigues, a quién sigues y tus avisos de venta. Vacía invita a explorar.
@MainActor
struct SiguiendoView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    /// Lleva a Buscar y cierra esta pantalla (lo decide quien la empujó).
    var alExplorar: () -> Void = {}

    @State private var modelo = SiguiendoModelo()
    @State private var abierto: String?
    @State private var artistaAbierto: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                EncabezadoPantalla(titulo: "Siguiendo", subtitulo: "Artistas, recintos y avisos de venta")
                contenido
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.mini)
            .padding(.bottom, Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
        .refreshable { await modelo.cargar(api: sesion.comprador) }
        .background(piel.fondo.ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
        .task { if sesion.comprador.api.tieneSesion { await modelo.cargar(api: sesion.comprador) } }
        .navigationDestination(item: $abierto) { (slug: String) in
            EventoDetalleView(slug: slug)
        }
        .navigationDestination(item: $artistaAbierto) { (slug: String) in
            ArtistaView(slug: slug)
        }
    }

    @ViewBuilder
    private var contenido: some View {
        if !sesion.comprador.api.tieneSesion {
            EstadoVacioView(
                icono: "ph_user_circle",
                titulo: "Entra para ver lo que sigues",
                detalle: "Cuando sigues a un artista o a un recinto, aquí ves sus próximas fechas. Se guarda en tu cuenta.",
                color: BtAccion.marca
            )
        } else {
            switch modelo.estado {
            case .inicial, .cargando:
                EsqueletoLista(filas: 3, alto: 88)
                    .accessibilityLabel("Cargando lo que sigues")
            case .fallo(let mensaje, let sinSenal):
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) {
                    Task { await modelo.cargar(api: sesion.comprador) }
                }
            case .listo(let datos):
                if datos.vacio {
                    EstadoVacioView(
                        icono: "ph_user_check",
                        titulo: "Aún no sigues a nadie",
                        detalle: "Toca «Seguir» en la página de un artista o en la ficha de un evento y te avisamos cuando anuncien fechas.",
                        color: BtAccion.marca,
                        accionTitulo: "Ver eventos",
                        accion: alExplorar
                    )
                } else {
                    listos(datos)
                }
            }
        }
    }

    private func listos(_ datos: SiguiendoModelo.Datos) -> some View {
        VStack(alignment: .leading, spacing: Esp.l) {
            if let mensaje = modelo.mensaje {
                Text(mensaje)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.bt.danger)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            if !datos.fechas.isEmpty {
                seccion("De quienes sigues") {
                    ForEach(datos.fechas) { (fecha: FechaDeSeguido) in filaDeFecha(fecha) }
                }
            }
            if !datos.seguidos.isEmpty {
                seccion("A quién sigues") {
                    ForEach(datos.seguidos) { (seguido: Seguido) in filaDeSeguido(seguido) }
                }
            }
            if !datos.avisos.isEmpty {
                seccion("Tus avisos de venta") {
                    ForEach(datos.avisos) { (aviso: AvisoDeVentaPropio) in filaDeAviso(aviso) }
                }
            }
        }
    }

    private func seccion<Contenido: View>(_ titulo: String, @ViewBuilder _ contenido: () -> Contenido) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(titulo)
                .btRol(BtLetra.headline)
                .foregroundStyle(piel.bt.text1)
                .accessibilityAddTraits(.isHeader)
            contenido()
        }
    }

    private func filaDeFecha(_ f: FechaDeSeguido) -> some View {
        let cuando: String = [CompradorLogica.diaYHora(f.inicio, zona: Formato.zonaDelEvento(f.zonaHorariaId)), f.recinto ?? ""]
            .filter { !$0.isEmpty }
            .joined(separator: " · ")
        return Button { abierto = f.slug } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(f.titulo)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                if !cuando.isEmpty {
                    Text(cuando)
                        .btRol(BtLetra.callout)
                        .foregroundStyle(piel.bt.text2)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                }
                if let porque = f.porque {
                    Text("Porque sigues a \(porque)")
                        .btRol(BtLetra.caption)
                        .foregroundStyle(piel.bt.goldText)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Abre el evento")
        .tarjeta(piel)
    }

    private func filaDeSeguido(_ s: Seguido) -> some View {
        let clave: String = s.tipo.rawValue + ":" + s.id
        let detalle: String = s.tipo == .artista ? "Artista" : (s.ciudad.map { "Recinto · \($0)" } ?? "Recinto")
        return HStack(spacing: Esp.s) {
            Button {
                if s.tipo == .artista, let slug = s.slug { artistaAbierto = slug }
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(s.nombre)
                        .btRol(BtLetra.bodyStrong)
                        .foregroundStyle(piel.bt.text1)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    Text(detalle)
                        .btRol(BtLetra.caption)
                        .foregroundStyle(piel.bt.text2)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(s.tipo != .artista || s.slug == nil)
            Button {
                Task { await modelo.dejarDeSeguir(s, api: sesion.comprador) }
            } label: {
                Text("Dejar de seguir")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.goldText)
                    .padding(.horizontal, Esp.s)
                    .frame(minHeight: BtTamano.tactilMinimo)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(modelo.ocupado(clave))
            .accessibilityLabel("Dejar de seguir a \(s.nombre)")
        }
        .tarjeta(piel, relleno: Esp.s + Esp.mini)
    }

    private func filaDeAviso(_ a: AvisoDeVentaPropio) -> some View {
        let estado: String = a.ventaAbierta ? "La venta ya abrió. ¡Ya puedes comprar!" : "Te avisamos cuando abra la venta"
        return HStack(spacing: Esp.s) {
            Button { abierto = a.slug } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(a.titulo)
                        .btRol(BtLetra.bodyStrong)
                        .foregroundStyle(piel.bt.text1)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    Text(estado)
                        .btRol(BtLetra.caption)
                        .foregroundStyle(a.ventaAbierta ? piel.bt.goldText : piel.bt.text2)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Abre el evento")
            Button {
                Task { await modelo.quitarAviso(a, api: sesion.comprador) }
            } label: {
                Text("Quitar")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.goldText)
                    .padding(.horizontal, Esp.s)
                    .frame(minHeight: BtTamano.tactilMinimo)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(modelo.ocupado("aviso:" + a.eventId))
            .accessibilityLabel("Quitar el aviso de \(a.titulo)")
        }
        .tarjeta(piel, relleno: Esp.s + Esp.mini)
    }
}
