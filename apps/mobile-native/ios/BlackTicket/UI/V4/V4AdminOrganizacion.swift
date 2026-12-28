import SwiftUI

// «Mi organización» desde Más: el marco común de sus cuatro pantallas y el catálogo de artistas. Gemelo de `ui/admin/organizacion` de
// Android; las reglas viven en `Data/MiOrganizacion.swift` y `Data/Org*.swift`.

// MARK: El marco

/// Barra, organización, y lo que se lee del API con su carga, su error y su vacío. `contenido` recibe lo leído y si caben dos columnas.
@MainActor
struct OrgPantalla<Dato: Equatable, Contenido: View>: View {
    let titulo: String
    let servicio: MiOrganizacionServicio
    let propia: String?
    /// La plataforma puede mirar otra organización.
    var eligeOrg = false
    @Binding var org: String
    /// Sube con cada cambio guardado y vuelve a leer.
    var version = 0
    let alAtras: () -> Void
    let leer: (String) async throws -> Dato
    @ViewBuilder let contenido: (Dato, Bool) -> Contenido

    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var leido: Dato? = nil
    /// De qué organización es lo leído: con otra elegida no se enseña ni se guarda encima.
    @State private var leidoDe = ""
    @State private var error: String? = nil
    @State private var sinSenal = false
    @State private var organizaciones: [NegOrganizacion] = []

    var body: some View {
        GeometryReader { (g: GeometryProxy) in
            let dosColumnas: Bool = g.size.width >= Adaptable.corteExpandida && !Adaptable.esLetraGrande(tamanoLetra)
            VStack(spacing: 0) {
                V4AdminBarraEdicion(titulo: titulo, dosColumnas: dosColumnas, alAtras: alAtras)
                if eligeOrg && organizaciones.count > 1 { menu }
                cuerpo(dosColumnas: dosColumnas)
            }
        }
        .v4Fondo()
        .task(id: "\(org)|\(version)") { await cargar() }
    }

    @ViewBuilder private func cuerpo(dosColumnas: Bool) -> some View {
        if let leido, leidoDe == org {
            VStack(spacing: 0) {
                if let error {
                    V4AdminAvisoActualizar(texto: error) { Task { await cargar() } }
                        .padding(.horizontal, V4Espacio.margen)
                }
                contenido(leido, dosColumnas)
                    .refreshable { await cargar() }
            }
        } else if let error {
            V4AdminMensaje(
                glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudo abrir",
                detalle: error, tono: sinSenal ? .aviso : .malo, accionTitulo: "Reintentar",
                accion: { Task { await cargar() } })
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            OrgLista(dosColumnas: false) {
                V4EsqueletoTarjeta(alto: 56)
                V4EsqueletoTarjeta(alto: 320)
            }
            .accessibilityLabel("Abriendo \(titulo)")
        }
    }

    private var menu: some View {
        let elegida: String = organizaciones.first(where: { (o: NegOrganizacion) -> Bool in o.id == org })?.nombre ?? "Organización"
        return Menu {
            ForEach(organizaciones) { (o: NegOrganizacion) in
                Button(o.nombre) { org = o.id }
            }
        } label: {
            HStack(spacing: V4Espacio.s2) {
                Text(elegida).font(V4Rol.etiqueta.font).lineLimit(1)
                V4Glifo("caret-down", .negrita, tam: 12)
            }
            .foregroundStyle(piel.v4.tx2)
            .frame(minHeight: V4Espacio.toque)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Organización: \(elegida)")
    }

    private func cargar() async {
        let deQuien: String = org
        do {
            if eligeOrg && organizaciones.isEmpty {
                do {
                    organizaciones = try await servicio.organizaciones()
                } catch {
                    // Con una organización propia se puede seguir sin la lista de las demás.
                    if deQuien.isEmpty || esCancelacion(error) { throw error }
                }
            }
            if deQuien.isEmpty {
                if let primera = organizaciones.first {
                    org = primera.id
                } else {
                    error = "Tu cuenta no tiene una organización asignada."
                }
                return
            }
            let nuevo: Dato = try await leer(deQuien)
            leido = nuevo
            leidoDe = deQuien
            error = nil
        } catch {
            if esCancelacion(error) { return }
            sinSenal = (error as? ApiError)?.esSinSenal ?? false
            self.error = AdminErrores.mensaje(error)
        }
    }
}

/// La columna que se desliza, con los márgenes de siempre.
struct OrgLista<Contenido: View>: View {
    let dosColumnas: Bool
    @ViewBuilder let contenido: () -> Contenido

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                contenido()
            }
            .frame(maxWidth: dosColumnas ? 1080 : Adaptable.anchoPanel, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s6)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

/// La columna corta de una pantalla de dos columnas: se queda a la vista mientras la larga se desliza (iPad acostado). Si no cabe
/// completa en la pantalla, se desliza como siempre. La fila que la contiene lleva `.fixedSize(horizontal: false, vertical: true)`.
private struct V4ColumnaQueSigue: ViewModifier {
    @State private var alto: CGFloat = 0

    func body(content: Content) -> some View {
        let propio: CGFloat = alto
        content
            .background {
                GeometryReader { (g: GeometryProxy) in
                    Color.clear.onChange(of: g.size.height, initial: true) { (_: CGFloat, nuevo: CGFloat) in alto = nuevo }
                }
            }
            .frame(maxHeight: .infinity, alignment: .top)
            .visualEffect { (vista: EmptyVisualEffect, g: GeometryProxy) in
                let visible: CGFloat = g.bounds(of: .scrollView(axis: .vertical))?.height ?? 0
                let tope: CGFloat = max(0, g.size.height - propio)
                let bajado: CGFloat = max(0, -g.frame(in: .scrollView(axis: .vertical)).minY)
                return vista.offset(y: propio > 0 && propio <= visible ? min(tope, bajado) : 0)
            }
    }
}

extension View {
    func v4ColumnaQueSigue() -> some View { modifier(V4ColumnaQueSigue()) }
}

/// El botón principal, fijo abajo.
struct OrgPie: View {
    let titulo: String
    let identificador: String
    let accion: () -> Void

    var body: some View {
        AdminEvPieFijo {
            V4Boton(titulo: titulo, glifo: "plus", accion: accion)
                .frame(maxWidth: Adaptable.anchoPanel)
                .accessibilityIdentifier(identificador)
        }
    }
}

/// Una fila que se toca: algo a la izquierda, dos renglones y un estado. Con letra grande el estado baja: nada se corta.
struct OrgFila<Inicio: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let titulo: String
    let detalle: String
    var estado: String? = nil
    var tono: V4TonoChip = .neutro
    let accion: () -> Void
    @ViewBuilder let inicio: () -> Inicio

    var body: some View {
        let c: V4Colores = piel.v4
        let apilada: Bool = Adaptable.esLetraGrande(tamanoLetra)
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                inicio()
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                    if !detalle.isEmpty { Text(detalle).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2) }
                    if apilada, let estado { V4Chip(texto: estado, tono: tono) }
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                if !apilada, let estado { V4Chip(texto: estado, tono: tono) }
                V4Glifo("caret-right", .negrita, tam: 14).foregroundStyle(c.tx3)
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minHeight: 72)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
    }
}

/// «Correo … ana@…»: nombre a la izquierda y valor a la derecha.
struct OrgDato: View {
    @Environment(\.piel) private var piel
    let nombre: String
    let valor: String

    init(_ nombre: String, _ valor: String) {
        self.nombre = nombre
        self.valor = valor
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s4) {
            Text(nombre).foregroundStyle(piel.v4.tx2)
            Text(valor)
                .foregroundStyle(piel.v4.tx)
                .multilineTextAlignment(.trailing)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .trailing)
        }
        .font(V4Rol.etiqueta.font)
        .accessibilityElement(children: .combine)
    }
}

/// Un campo de enlace, correo o usuario: sin mayúsculas ni corrector.
struct OrgCampoLiteral: View {
    let titulo: String
    @Binding var texto: String
    var teclado: UIKeyboardType = .URL
    var error: String? = nil
    var ayuda: String? = nil

    var body: some View {
        CampoBT(titulo: titulo, texto: $texto, teclado: teclado, mayusculas: .never, corregir: false, error: error, ayuda: ayuda)
    }
}

// MARK: Artistas

private enum OrgArtistasHoja: Identifiable {
    case nuevo
    case uno(OrgArtista)

    var id: String {
        switch self {
        case .nuevo: return "nuevo"
        case .uno(let a): return a.id
        }
    }
}

/// El catálogo del que se arma el cartel de cada evento. La gerencia de recinto lo lee; quien administra lo cambia.
@MainActor
struct V4AdminArtistasView: View {
    let servicio: MiOrganizacionServicio
    let rol: String?
    let alAtras: () -> Void

    @Environment(\.piel) private var piel
    @State private var org: String
    @State private var version = 0
    @State private var aviso: String? = nil
    @State private var texto = ""
    @State private var hoja: OrgArtistasHoja? = nil

    init(servicio: MiOrganizacionServicio, rol: String?, organizacionId: String?, alAtras: @escaping () -> Void) {
        self.servicio = servicio
        self.rol = rol
        self.alAtras = alAtras
        self._org = State(initialValue: organizacionId ?? "")
    }

    private var edita: Bool { MiOrganizacion.puedeEditarArtistas(rol) }

    var body: some View {
        OrgPantalla(
            titulo: "Artistas", servicio: servicio, propia: org, org: $org, version: version, alAtras: alAtras,
            leer: { (_: String) in try await servicio.artistas() }
        ) { (lista: [OrgArtista], dos: Bool) in
            pagina(lista, dos: dos)
        }
        .sheet(item: $hoja) { (h: OrgArtistasHoja) in
            hojaDe(h).pielV2()
        }
    }

    private func pagina(_ lista: [OrgArtista], dos: Bool) -> some View {
        OrgLista(dosColumnas: dos) {
            if let aviso { V4AdminNota(texto: aviso, tono: .ok) }
            if lista.isEmpty {
                V4AdminMensaje(
                    glifo: "microphone-stage", titulo: "Todavía no hay artistas",
                    detalle: edita ? "Con ellos armas el cartel de cada evento." : nil)
            } else {
                V4AdminBusqueda(placeholder: "Nombre o género", texto: $texto, identificador: "artistas.buscar")
                resultados(OrgArtistas.filtrar(lista, texto), total: lista.count, dos: dos)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if edita { OrgPie(titulo: "Nuevo artista", identificador: "artistas.nuevo") { abrir(.nuevo) } }
        }
    }

    @ViewBuilder private func resultados(_ vistos: [OrgArtista], total: Int, dos: Bool) -> some View {
        if vistos.isEmpty {
            Text("Ningún artista coincide.").font(V4Rol.cuerpo.font).foregroundStyle(piel.v4.tx2)
        } else {
            let mitad: Int = dos ? (vistos.count + 1) / 2 : vistos.count
            HStack(alignment: .top, spacing: V4Espacio.s6) {
                columna(Array(vistos.prefix(mitad)))
                if dos {
                    if mitad < vistos.count {
                        columna(Array(vistos.dropFirst(mitad)))
                    } else {
                        Color.clear.frame(maxWidth: .infinity, maxHeight: 1)
                    }
                }
            }
            Text(MiOrganizacion.cuantos(total, "artista", "artistas")).font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx3)
        }
    }

    private func columna(_ lista: [OrgArtista]) -> some View {
        V4AdminGrupo {
            LazyVStack(spacing: 0) {
                ForEach(lista) { (a: OrgArtista) in
                    if a.id != lista.first?.id { V4AdminFilete() }
                    OrgFila(titulo: a.nombre, detalle: a.resumen, accion: { abrir(.uno(a)) }) {
                        FotoArtista(ruta: a.imagen, lado: 48, nombre: a.nombre, modulo: "arte")
                    }
                    .accessibilityIdentifier("artistas.fila")
                }
            }
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private func hojaDe(_ h: OrgArtistasHoja) -> some View {
        switch h {
        case .nuevo:
            ArtistaHoja(artista: nil, edita: edita, servicio: servicio, alTerminar: { (t: String) in hecho(t) })
        case .uno(let a):
            ArtistaHoja(artista: a, edita: edita, servicio: servicio, alTerminar: { (t: String) in hecho(t) })
        }
    }

    private func abrir(_ h: OrgArtistasHoja) {
        aviso = nil
        hoja = h
    }

    private func hecho(_ mensaje: String) {
        aviso = mensaje
        hoja = nil
        version += 1
    }
}

@MainActor
private struct ArtistaHoja: View {
    let artista: OrgArtista?
    let edita: Bool
    let servicio: MiOrganizacionServicio
    let alTerminar: (String) -> Void

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion(decir: AdminErrores.mensaje)
    @State private var f: OrgArtistaEscrito
    @State private var intento = false
    @State private var borrando = false

    init(artista: OrgArtista?, edita: Bool, servicio: MiOrganizacionServicio, alTerminar: @escaping (String) -> Void) {
        self.artista = artista
        self.edita = edita
        self.servicio = servicio
        self.alTerminar = alTerminar
        self._f = State(initialValue: OrgArtistaEscrito(artista))
    }

    private var conCambios: Bool { f != OrgArtistaEscrito(artista) }

    var body: some View {
        AdminHojaMarco(titulo: artista?.nombre ?? "Nuevo artista", subtitulo: artista?.resumen) {
            if edita { campos } else { ficha }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if edita {
                AdminEvPieFijo {
                    if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                    V4Boton(titulo: artista == nil ? "Agregar artista" : "Guardar cambios", cargando: accion.trabajando) { guardar() }
                        .disabled(accion.trabajando)
                }
            }
        }
        .interactiveDismissDisabled(accion.trabajando || conCambios)
        .onChange(of: f) { accion.limpiar() }
        .confirmationDialog("¿Borrar a \(artista?.nombre ?? "")?", isPresented: $borrando, titleVisibility: .visible) {
            Button("Borrar", role: .destructive) { borrar() }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text("Su página pública deja de existir. No se puede deshacer.")
        }
    }

    @ViewBuilder private var campos: some View {
        let faltas: [String: String] = OrgArtistas.faltas(f)
        if !MiOrganizacion.limpio(f.imagen).isEmpty { FotoArtista(ruta: f.imagen, lado: 88, nombre: f.nombre, modulo: "arte") }
        CampoBT(titulo: "Nombre", texto: $f.nombre, mayusculas: .words, error: intento ? faltas["nombre"] : nil)
            .accessibilityIdentifier("artistas.nombre")
        CampoBT(titulo: "Género", texto: $f.genero, error: faltas["genero"])
        AdminEvTextoLargo(titulo: "Biografía", texto: $f.bio, error: faltas["bio"], lineasMinimas: 3, lineasMaximas: 8, maximoDeLetras: 2000)
        V4AdminImagenDeFicha(uso: .artista, textoElegir: "Elegir foto", servicio: servicio, accion: accion, valor: $f.imagen)
        if !V4AdminImagenDeFicha.esSubida(f.imagen) {
            OrgCampoLiteral(titulo: "Enlace de la foto", texto: $f.imagen, error: intento ? faltas["imagen"] : nil)
        }
        OrgCampoLiteral(titulo: "Instagram", texto: $f.instagram, teclado: .twitter, error: intento ? faltas["instagram"] : nil)
        OrgCampoLiteral(titulo: "Spotify", texto: $f.spotify, error: intento ? faltas["spotify"] : nil)
        OrgCampoLiteral(titulo: "Sitio web", texto: $f.sitio, error: intento ? faltas["sitio"] : nil)
        if let artista {
            if artista.sePuedeBorrar {
                V4Boton(titulo: "Borrar artista", glifo: "trash", estilo: .peligro) { borrando = true }
                    .disabled(accion.trabajando)
            } else {
                Text("Para borrarlo, quítalo antes de \(MiOrganizacion.cuantos(artista.eventos, "evento", "eventos")).")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(piel.v4.tx2)
            }
        }
    }

    /// Para quien solo consulta: lo que hay, sin campos apagados.
    @ViewBuilder private var ficha: some View {
        FotoArtista(ruta: f.imagen, lado: 88, nombre: f.nombre, modulo: "arte")
        if !f.bio.isEmpty { Text(f.bio).font(V4Rol.cuerpo.font).foregroundStyle(piel.v4.tx) }
        if !(f.instagram + f.spotify + f.sitio).isEmpty {
            V4Tarjeta {
                VStack(spacing: V4Espacio.s3) {
                    if !f.instagram.isEmpty { OrgDato("Instagram", f.instagram) }
                    if !f.spotify.isEmpty { OrgDato("Spotify", f.spotify) }
                    if !f.sitio.isEmpty { OrgDato("Sitio web", f.sitio) }
                }
            }
        }
    }

    private func guardar() {
        intento = true
        if !OrgArtistas.faltas(f).isEmpty { return }
        if !conCambios {
            cerrar()
            return
        }
        let escrito: OrgArtistaEscrito = f
        let original: OrgArtista? = artista
        Task {
            let bien: Bool = await accion.correr {
                if let original { try await servicio.editarArtista(original, escrito) } else { try await servicio.crearArtista(escrito) }
            }
            if bien { alTerminar(original == nil ? "Artista agregado." : "Artista guardado.") }
        }
    }

    private func borrar() {
        guard let artista else { return }
        Task {
            if await accion.correr({ try await servicio.borrarArtista(artista.id) }) { alTerminar("Artista borrado.") }
        }
    }
}
