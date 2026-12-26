import SwiftUI

// M-EVENTOS (iOS) · lo que conecta Crear, Editar y Recintos con la pestaña «Eventos» y con la ficha de cada evento:
//  - «Crear» arriba a la derecha de la lista (solo ADMIN y SUPER_ADMIN, lo mismo que autoriza el API).
//  - El grupo «Evento» de la ficha: Editar, Revisar y publicar, Duplicar y Cancelar (mismo orden y mismos textos que Android,
//    `AccionesDeEvento`). Cada fila abre la pantalla de edición, y la última tres entran directo a su hoja.
//  - «Recintos y mapas» se abre a pantalla completa desde la creación y la edición.
// El Promotor no ve nada de esto: su cuenta solo usa las rutas de `promoter/*`.

/// Una petición de abrir la edición de un evento, con la hoja que debe abrirse sola (`nil` = el centro de edición).
struct AdminEvEdicionPedida: Identifiable {
    let id: UUID = UUID()
    let eventoId: String
    let inicial: AdminEvEditarHoja?
}

// MARK: Grupo «Evento» de la ficha

/// Las acciones de administrar un evento. No dibuja nada si el rol no puede.
struct AdminEvGrupoEvento: View {
    let rol: String?
    let alPedir: (AdminEvEditarHoja?) -> Void

    private func fila(
        _ titulo: String, _ icono: String, _ detalle: String, peligro: Bool = false, hoja: AdminEvEditarHoja?
    ) -> DatosFila {
        var d = DatosFila(titulo: titulo)
        d.icono = icono
        d.subtitulo = detalle
        d.subtituloCompleto = true
        d.peligro = peligro
        d.accion = { alPedir(hoja) }
        return d
    }

    var body: some View {
        if AdminEvPermisos.puedeAdministrarEventos(rol: rol) {
            GrupoBT(
                titulo: "Evento",
                filas: [
                    fila("Editar evento", "ph_gear", "Datos, horarios, zonas, fases y artistas", hoja: nil),
                    fila("Fechas", "ph_calendar_dots", "Agregar, mover o reprogramar", hoja: .fechas),
                    fila("Revisar y publicar", "ph_broadcast", "Lo que falta antes de que se venda", hoja: .publicar),
                    fila("Duplicar", "ph_copy", "Una copia en otra fecha", hoja: .duplicar),
                    fila(
                        "Cancelar evento", "ph_calendar_x", "Devuelve el dinero de todas las órdenes", peligro: true,
                        hoja: .cancelar),
                ])
        }
    }
}

// MARK: Presentar la edición

/// Cubre la pantalla con la edición del evento pedido y, desde ahí, con «Recintos y mapas». Como no puede haber dos pantallas
/// completas a la vez, la de Recintos cuelga de un fondo aparte de la de edición.
struct AdminEvPresentaEdicion: ViewModifier {
    @Binding var pedida: AdminEvEdicionPedida?
    let alCambiar: () -> Void

    @State private var recintosAbierto = false

    func body(content: Content) -> some View {
        content
            .fullScreenCover(item: $pedida) { (p: AdminEvEdicionPedida) in
                AdminEvEditarView(
                    eventoId: p.eventoId, inicial: p.inicial, alCambiar: alCambiar,
                    alVerRecintos: { recintosAbierto = true })
            }
            .background(
                Color.clear
                    .fullScreenCover(isPresented: $recintosAbierto) {
                        RecintosRaizView()
                    }
            )
    }
}

// MARK: Presentar la creación

/// Cubre la pantalla con «Crear evento». Al terminar abre el evento nuevo en su edición (una vez que la pantalla de crear ya
/// bajó) y siempre avisa para que la lista se recargue. «Recintos y mapas» se abre ENCIMA de la creación, sin perder lo escrito.
struct AdminEvPresentaCreacion: ViewModifier {
    @Binding var creando: Bool
    @Binding var edicion: AdminEvEdicionPedida?
    let alCambiar: () -> Void

    func body(content: Content) -> some View {
        content
            .fullScreenCover(isPresented: $creando) {
                AdminEvCreacionContenido(
                    alAbrir: { (id: String) in abrir(id) },
                    alCerrar: {
                        creando = false
                        alCambiar()
                    })
            }
    }

    private func abrir(_ id: String) {
        creando = false
        alCambiar()
        if id.isEmpty { return }
        Task {
            try? await Task.sleep(nanoseconds: 500_000_000)
            edicion = AdminEvEdicionPedida(eventoId: id, inicial: nil)
        }
    }
}

/// La creación con su propia presentación de Recintos encima.
private struct AdminEvCreacionContenido: View {
    let alAbrir: (String) -> Void
    let alCerrar: () -> Void

    @State private var recintosAbierto = false

    var body: some View {
        AdminEvCrearView(alAbrir: alAbrir, alCerrar: alCerrar, alVerRecintos: { recintosAbierto = true })
            .fullScreenCover(isPresented: $recintosAbierto) {
                RecintosRaizView()
            }
    }
}

extension View {
    /// La edición de un evento a pantalla completa (con Recintos y mapas encima si la pide).
    func adminEvPresentaEdicion(_ pedida: Binding<AdminEvEdicionPedida?>, alCambiar: @escaping () -> Void) -> some View {
        modifier(AdminEvPresentaEdicion(pedida: pedida, alCambiar: alCambiar))
    }

    /// «Crear evento» a pantalla completa; al terminar abre el evento nuevo en `edicion`.
    func adminEvPresentaCreacion(
        _ creando: Binding<Bool>, edicion: Binding<AdminEvEdicionPedida?>, alCambiar: @escaping () -> Void
    ) -> some View {
        modifier(AdminEvPresentaCreacion(creando: creando, edicion: edicion, alCambiar: alCambiar))
    }
}

// MARK: Botón «Crear»

/// «Crear» de la barra de la lista de eventos: oro, con su ícono y 48 pt de zona táctil.
struct AdminEvBotonCrear: View {
    @Environment(\.piel) private var piel
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            HStack(spacing: 6) {
                IconoBT("ph_plus", tam: 18)
                Text("Crear")
                    .font(BtFuente.calloutSemibold)
            }
            .foregroundStyle(piel.bt.goldText)
            .frame(minWidth: BtTamano.tactilMinimo, minHeight: BtTamano.tactilMinimo)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Crear evento")
    }
}

/// «Ver el calendario» de la barra de Eventos (solo ADMIN y SUPER_ADMIN, como Android): abre el mes con sus eventos.
struct AdminEvBotonCalendario: View {
    @Environment(\.piel) private var piel
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            IconoBT("ph_calendar_blank", tam: 22)
                .foregroundStyle(piel.bt.goldText)
                .frame(minWidth: BtTamano.tactilMinimo, minHeight: BtTamano.tactilMinimo)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Ver el calendario")
    }
}
