import SwiftUI

// M-EVENTOS (iOS) · «Mapa y recinto» de un evento: dónde es y en qué paso está su mapa de butacas. El mapa se crea, se edita y se
// publica en «Recintos y mapas» (pantalla propia); aquí solo se consulta, y de aquí se salta a esa pantalla. Si la app que presenta
// esta hoja no ofrece «Recintos y mapas» (`alVerRecintos` es nil), se dice dónde se edita en lugar de dejar un botón muerto.

@MainActor
struct AdminEvSecMapaHoja: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alVerRecintos: (() -> Void)?

    @State private var recinto: AdminEvRecinto? = nil
    @State private var cargando: Bool = true
    @State private var mensajeDeError: String? = nil

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alVerRecintos: (() -> Void)? = nil) {
        self.evento = evento
        self.servicio = servicio
        self.alVerRecintos = alVerRecintos
    }

    private var nombreDelRecinto: String {
        if let r = recinto { return r.nombre }
        return evento.recintoNombre.isEmpty ? "Sin recinto" : evento.recintoNombre
    }

    private var estadoDelMapa: EstadoMapaRecinto {
        EstadoMapaRecinto(servidor: recinto?.estadoDelMapa)
    }

    private var filas: [DatosFila] {
        var lista: [DatosFila] = []
        var lugar: String? = nil
        if let r = recinto, !r.subtitulo.isEmpty { lugar = r.subtitulo }
        lista.append(AdminEvEditarFilas.fila(nombreDelRecinto, icono: "ph_map_pin", subtitulo: lugar))
        if let r = recinto {
            lista.append(
                AdminEvEditarFilas.fila(
                    "Mapa de butacas", icono: "ph_map_trifold", subtitulo: r.textoDelMapa, valor: nil))
            lista.append(
                AdminEvEditarFilas.fila(
                    "Estado del mapa", icono: "ph_shield_check", subtitulo: estadoDelMapa == .publicado ? nil : estadoDelMapa.ayuda,
                    valor: estadoDelMapa.titulo))
        }
        return lista
    }

    var body: some View {
        AdminHojaMarco(titulo: "Mapa y recinto", subtitulo: evento.titulo) {
            GrupoBT(filas: filas)
            estadoDeLaCarga
            if evento.tieneCompras {
                AdminV2Aviso(
                    texto: "Ya hay compras: el recinto y el día de inicio no se pueden cambiar.", tipo: .aviso,
                    icono: "ph_lock")
            }
            accionesDelMapa
        }
        .task { await cargar() }
    }

    @ViewBuilder private var estadoDeLaCarga: some View {
        if cargando {
            EstadoCargandoView(texto: "Leyendo el recinto…")
        } else if let mensaje = mensajeDeError {
            VStack(alignment: .leading, spacing: Esp.s) {
                AdminV2Aviso(texto: mensaje, tipo: .error)
                BotonBT(titulo: "Reintentar", estilo: .texto, icono: "ph_arrow_clockwise") {
                    Task { await cargar() }
                }
            }
        } else if recinto == nil {
            AdminV2Aviso(
                texto: "No encontramos este recinto en tu lista. Revisa «Recintos y mapas» para ver si sigue ahí.",
                tipo: .aviso)
        }
    }

    @ViewBuilder private var accionesDelMapa: some View {
        if let alVer = alVerRecintos {
            BotonBT(titulo: "Recintos y mapas", estilo: .secundario, icono: "ph_map_trifold") {
                alVer()
            }
        } else {
            AdminV2Aviso(
                texto: "El mapa se crea y se publica en Recintos. Tu cuenta no tiene ese permiso: pídeselo a un administrador.",
                tipo: .info)
        }
    }

    private func cargar() async {
        cargando = true
        mensajeDeError = nil
        defer { cargando = false }
        do {
            let lista: [AdminEvRecinto] = try await servicio.recintos()
            recinto = lista.first(where: { (r: AdminEvRecinto) -> Bool in r.id == evento.recintoId })
        } catch {
            if esCancelacion(error) { return }
            mensajeDeError = AdminEvErrores.mensaje(error)
        }
    }
}
