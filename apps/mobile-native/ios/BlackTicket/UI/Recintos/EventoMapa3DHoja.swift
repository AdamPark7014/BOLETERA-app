import SwiftUI

// «Ver en 3D» de un EVENTO: el mismo visor de `UI/Visor3D` que usa el comprador y el recinto, con el mapa del evento y, si el
// servidor los da, los asientos ya vendidos. La usan la ficha del evento del admin y el plano de asientos de la taquilla.
//
// El visor no cobra ni vende: aquí solo se recorre la sala. Si el evento no tiene mapa de asientos, o no se pudo traer, la
// pantalla lo dice y deja reintentar; nunca queda un lienzo negro sin explicación.

struct EventoMapa3DHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.api) private var api
    @StateObject private var control = ControlVisor3D()

    /// El evento cuyo mapa se ve; `nil` cuando se enseña el plano de un recinto sin funciones (`planoId`).
    let eventId: String?
    /// El plano en uso de un recinto (`GET discovery/plans/{layoutId}`): solo se usa si no hay evento.
    var planoId: String? = nil
    let titulo: String
    /// Una zona a resaltar al abrir (id de oferta, `zone` o id de sección).
    var zonaResaltada: String? = nil
    /// El mapa (`GET inventory/:id/map`) si la pantalla de atrás ya lo bajó: así no se descarga dos veces.
    var seatMapJson: String? = nil
    /// Debajo del título, como en «Elegir lugares» del comprador (el evento y el lugar); sin él dice «Mapa en 3D».
    var subtitulo: String? = nil
    /// El nombre del evento para la pantalla grande del escenario (solo lo dibuja el estilo realista). Sin él no se manda nada.
    var tituloEnPantalla: String? = nil
    /// Las capas «Precio» y «Ocupación»; el 3D de un recinto no ofrece ninguna de las dos.
    var conCapas = true

    private enum Fase {
        case cargando
        case listo(DatosVisor3D)
        case sinMapa
        case fallo
    }

    @State private var fase: Fase = .cargando

    var body: some View {
        var restablecer: (() -> Void)? = nil
        if haceFalta3D { restablecer = { control.recentrar() } }
        let alRestablecer: (() -> Void)? = restablecer
        return VStack(spacing: 0) {
            // La misma cabecera de «Elegir lugares» del comprador (`V4MapaCabecera`): volver redondo, título normal y el subtítulo
            // completo en una línea (antes era la barra vieja, con otra letra y «Mapa en 3D» cortado).
            V4MapaCabecera(
                titulo: titulo,
                subtitulo: subtitulo ?? "Mapa en 3D",
                en3D: true,
                alVolver: { cerrar() },
                alRestablecer: alRestablecer
            )
            contenido
        }
        .background(piel.v4.bg.ignoresSafeArea())
        .task { await cargar() }
    }

    private var haceFalta3D: Bool {
        if case .listo = fase { return true }
        return false
    }

    @ViewBuilder
    private var contenido: some View {
        switch fase {
        case .cargando:
            EstadoCargandoView(texto: "Armando el 3D…").frame(maxWidth: .infinity, maxHeight: .infinity)
        case .sinMapa:
            EstadoVacioView(
                icono: "ph_map_trifold",
                titulo: eventId == nil ? "El plano no está disponible" : "Este evento no tiene mapa en 3D",
                detalle: eventId == nil
                    ? "Este recinto todavía no lo publica."
                    : "Se vende por zona y cantidad, o el mapa todavía no se publica."
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .fallo:
            EstadoErrorView(mensaje: "No se pudo traer el mapa en 3D. Revisa tu conexión e inténtalo otra vez.") {
                Task { await cargar() }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .listo(let datos):
            Visor3D(datos: datos, control: control, alVerPlano: { cerrar() }, gestos: .siempre, conCapas: conCapas)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private var rutaDelMapa: String? {
        if let eventId { return "inventory/\(ApiComprador.segmento(eventId))/map" }
        if let planoId { return "discovery/plans/\(ApiComprador.segmento(planoId))" }
        return nil
    }

    /// Baja el mapa (si no vino ya) y los asientos vendidos. Sin estados de asiento el 3D abre igual.
    private func cargar() async {
        fase = .cargando
        var mapa: String? = seatMapJson
        if mapa == nil, let ruta = rutaDelMapa {
            do {
                let datos: Data = try await api.get(ruta, auth: false)
                mapa = String(data: datos, encoding: .utf8)
            } catch {
                if esCancelacion(error) || Task.isCancelled { return }
                if let falla = error as? ApiError, falla.codigo == 404 {
                    fase = .sinMapa
                } else {
                    fase = .fallo
                }
                return
            }
        }
        guard let mapaListo = mapa, !mapaListo.isEmpty else {
            fase = .sinMapa
            return
        }
        var estados: String? = nil
        if let eventId, let datos = try? await api.get("3d/events/\(ApiComprador.segmento(eventId))/interactive", auth: false) {
            estados = String(data: datos, encoding: .utf8)
        }
        if Task.isCancelled { return }
        // El mismo dibujo que el 3D del comprador: estilo realista, el tema de la piel y la calidad que pide el teléfono (antes salía el
        // dibujo viejo, de cajas).
        var datos: DatosVisor3D = DatosVisor3D(
            seatMapJson: mapaListo, tema: piel.oscura ? .noche : .marfil, calidad: Visor3DEstilo.calidadActual(),
            zonaResaltada: zonaResaltada, interactiveJson: estados
        )
        datos.realista = Visor3DEstilo.realista
        let nombre: String = (tituloEnPantalla ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !nombre.isEmpty { datos.tituloEnPantalla = nombre }
        fase = .listo(datos)
    }
}
