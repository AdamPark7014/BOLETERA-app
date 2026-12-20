import SwiftUI

// Artistas de un evento: quién se presenta y en qué orden aparece en el cartel (el primero es el estelar). Se agregan desde el
// catálogo; los artistas nuevos se dan de alta en el panel web. Es la gemela de `HojaArtistasDelEvento` de Android
// (`HojasDeVenta.kt`): mismos textos, mismo tope (30) y mismo gesto (tocar el nombre cambia entre estelar y abridor).

/// La hoja de los artistas del evento. Guarda la lista completa y en orden con `servicio.fijarArtistas`, llama a `alGuardar` y
/// se cierra sola.
@MainActor
struct AdminEvArtistasHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alGuardar: () -> Void

    /// La carga de los artistas que ya tiene el evento.
    @State private var pantalla = AdminPantallaEstado<[AdminEvArtista]>()
    /// La lista que se está armando; arranca con la del servidor y cambia con cada toque.
    @State private var lista: [AdminEvArtista] = []
    @State private var listaLlena = false
    @State private var catalogo: [AdminEvArtistaDeCatalogo] = []
    @State private var catalogoCargado = false
    @State private var catalogoFallo = false
    @State private var busqueda = ""
    @State private var trabajando = false
    @State private var problema: String?

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alGuardar: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alGuardar = alGuardar
    }

    var body: some View {
        AdminHojaMarco(titulo: "Artistas", subtitulo: "El primero es el estelar; el orden es el del cartel") {
            AdminCargaView(
                pantalla: pantalla,
                textoCargando: "Buscando los artistas…",
                detalleSinPermiso: AdminEvVentaReglas.sinPermiso,
                reintentar: { Task { await cargar() } }
            ) { (_: [AdminEvArtista]) in
                contenido
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .interactiveDismissDisabled(trabajando)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if listaLlena {
                AdminEvVentaPie(textoDelBoton: "Guardar cambios", problema: problema, trabajando: trabajando) {
                    guardar()
                }
            }
        }
        .task(id: evento.id) { await cargar() }
    }

    // MARK: Contenido

    @ViewBuilder private var contenido: some View {
        if lista.isEmpty {
            AdminV2Texto(texto: "Todavía no hay artistas en este evento.")
        } else {
            VStack(spacing: Esp.s) {
                ForEach(AdminEvVentaReglas.conIndice(lista)) { (item: AdminEvVentaArtistaConIndice) in
                    filaDelCartel(item)
                }
            }
        }
        seccionAgregar
    }

    /// Un artista del cartel: su nombre y papel (tocarlo los cambia) y las flechas de subir, bajar y quitar.
    private func filaDelCartel(_ item: AdminEvVentaArtistaConIndice) -> some View {
        let colores: BtColores = piel.bt
        let a: AdminEvArtista = item.artista
        let i: Int = item.indice
        let ultimo: Int = lista.count - 1
        return HStack(spacing: 0) {
            Button {
                lista = AdminEvVentaReglas.conPapelAlternado(lista, indice: i)
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(a.nombre)
                        .btRol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    Text(AdminEvVentaReglas.textoDelPapel(a.papel))
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, minHeight: BtTamano.tactilMinimo, alignment: .leading)
                .padding(.vertical, Esp.s)
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel(a.nombre + ", " + AdminEvArtista.etiquetaDePapel(a.papel))
            .accessibilityHint("Toca para cambiar entre estelar y abridor")
            AdminEvVentaBotonDeFlecha(icono: "ph_caret_up", descripcion: "Subir a " + a.nombre, habilitado: i > 0) {
                lista = AdminEvEdicion.moverArtista(lista, indice: i, paso: -1)
            }
            AdminEvVentaBotonDeFlecha(icono: "ph_caret_down", descripcion: "Bajar a " + a.nombre, habilitado: i < ultimo) {
                lista = AdminEvEdicion.moverArtista(lista, indice: i, paso: 1)
            }
            AdminEvVentaBotonDeFlecha(icono: "ph_x", descripcion: "Quitar a " + a.nombre) {
                lista = AdminEvVentaReglas.sinArtista(lista, indice: i)
            }
        }
        .padding(.leading, Esp.m)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }

    // MARK: Agregar desde el catálogo

    @ViewBuilder private var seccionAgregar: some View {
        if AdminEvVentaReglas.estaLlena(lista) {
            AdminV2Aviso(texto: AdminEvVentaReglas.avisoDeTope, tipo: .aviso)
        } else {
            CampoBT(
                titulo: "Buscar artista para agregar", texto: $busqueda, marcador: "Nombre del artista",
                mayusculas: .words, corregir: false)
            if catalogoFallo {
                AdminV2Aviso(texto: "No pude cargar el catálogo de artistas.", tipo: .error)
                BotonBT(titulo: "Reintentar", estilo: .texto, icono: "ph_arrows_clockwise") {
                    Task { await cargarCatalogo() }
                }
            }
            let disponibles: [AdminEvArtistaDeCatalogo] = AdminEvVentaReglas.disponibles(
                catalogo: catalogo, enLista: lista, busqueda: busqueda)
            if !disponibles.isEmpty {
                GrupoBT(filas: disponibles.map { (c: AdminEvArtistaDeCatalogo) -> DatosFila in filaDelCatalogo(c) })
            } else if catalogoCargado && !busqueda.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                AdminV2Texto(texto: "Ese artista no está en el catálogo. Los artistas nuevos se dan de alta en el panel web.")
            }
        }
    }

    private func filaDelCatalogo(_ c: AdminEvArtistaDeCatalogo) -> DatosFila {
        var d = DatosFila(titulo: c.nombre)
        d.icono = "ph_music_note"
        d.subtitulo = c.genero.isEmpty ? nil : c.genero
        d.valor = "Agregar"
        d.chevron = false
        d.accion = { agregarDelCatalogo(c) }
        return d
    }

    private func agregarDelCatalogo(_ c: AdminEvArtistaDeCatalogo) {
        lista = AdminEvEdicion.conArtista(lista, c)
        busqueda = ""
    }

    // MARK: Cargar y guardar

    private func cargar() async {
        pantalla.empezar()
        do {
            let actuales: [AdminEvArtista] = try await servicio.artistasDelEvento(evento.id)
            pantalla.exito(actuales)
            // Solo la primera vez: volver a cargar no pisa lo que la persona ya cambió.
            if !listaLlena {
                lista = actuales
                listaLlena = true
            }
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
            return
        }
        await cargarCatalogo()
    }

    private func cargarCatalogo() async {
        catalogoFallo = false
        do {
            catalogo = try await servicio.catalogoDeArtistas()
            catalogoCargado = true
        } catch {
            if esCancelacion(error) { return }
            catalogoFallo = true
        }
    }

    private func guardar() {
        guard !trabajando, listaLlena else { return }
        problema = nil
        trabajando = true
        let aGuardar: [AdminEvArtista] = lista
        Task {
            do {
                _ = try await servicio.fijarArtistas(eventoId: evento.id, aGuardar)
                trabajando = false
                alGuardar()
                cerrar()
            } catch {
                trabajando = false
                if esCancelacion(error) { return }
                problema = AdminEvErrores.mensaje(error)
            }
        }
    }
}
