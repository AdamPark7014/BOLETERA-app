import SwiftUI

// «Marca y tienda»: la vista previa de la tienda, que cambia mientras se escribe, y debajo la identidad, los textos de la portada y los datos
// de la organización. Un solo «Guardar» manda solo lo que cambió. Gemelo de `MarcaPantalla.kt` de Android.

@MainActor
struct V4AdminMarcaView: View {
    let servicio: MiOrganizacionServicio
    let rol: String?
    let propia: String?
    let alAtras: () -> Void

    @State private var org: String
    @State private var version = 0
    @State private var sucio = false
    @State private var preguntaSalir = false

    init(servicio: MiOrganizacionServicio, rol: String?, organizacionId: String?, alAtras: @escaping () -> Void) {
        self.servicio = servicio
        self.rol = rol
        self.propia = organizacionId
        self.alAtras = alAtras
        self._org = State(initialValue: organizacionId ?? "")
    }

    var body: some View {
        OrgPantalla(
            titulo: "Marca y tienda", servicio: servicio, propia: propia, eligeOrg: MiOrganizacion.puedeElegirOrganizacion(rol), org: $org,
            version: version, alAtras: { if sucio { preguntaSalir = true } else { alAtras() } },
            leer: { (o: String) in try await servicio.marca(o, propia: propia) }
        ) { (m: OrgMarcaLeida, dos: Bool) in
            MarcaEditor(m: m, org: org, propia: propia, servicio: servicio, dos: dos, sucio: $sucio, recargar: { version += 1 })
                .id(org)
        }
        .confirmationDialog("¿Salir sin guardar?", isPresented: $preguntaSalir, titleVisibility: .visible) {
            Button("Salir sin guardar", role: .destructive) { alAtras() }
            Button("Seguir editando", role: .cancel) {}
        }
    }
}

@MainActor
private struct MarcaEditor: View {
    let m: OrgMarcaLeida
    let org: String
    let propia: String?
    let servicio: MiOrganizacionServicio
    let dos: Bool
    @Binding var sucio: Bool
    let recargar: () -> Void

    @Environment(\.piel) private var piel
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion(decir: AdminErrores.mensaje)
    @State private var f: OrgMarcaEscrita
    @State private var intento = false
    @State private var guardado = false
    @State private var preguntaDireccion = false

    init(
        m: OrgMarcaLeida, org: String, propia: String?, servicio: MiOrganizacionServicio, dos: Bool, sucio: Binding<Bool>,
        recargar: @escaping () -> Void
    ) {
        self.m = m
        self.org = org
        self.propia = propia
        self.servicio = servicio
        self.dos = dos
        self._sucio = sucio
        self.recargar = recargar
        self._f = State(initialValue: OrgMarcaEscrita(m))
    }

    private var hayCambios: Bool { OrgMarca.cambios(m, f).hay }

    var body: some View {
        OrgLista(dosColumnas: dos) {
            if guardado { V4AdminNota(texto: "Cambios guardados.", tono: .ok) }
            if dos {
                HStack(alignment: .top, spacing: V4Espacio.s6) {
                    MarcaVistaPrevia(f: f, foto: m.contenido.foto).frame(maxWidth: .infinity).v4ColumnaQueSigue()
                    VStack(alignment: .leading, spacing: V4Espacio.s4) { campos }.frame(maxWidth: .infinity)
                }
                .fixedSize(horizontal: false, vertical: true)
            } else {
                MarcaVistaPrevia(f: f, foto: m.contenido.foto)
                campos
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if hayCambios || accion.trabajando {
                AdminEvPieFijo {
                    if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                    V4Boton(titulo: "Guardar cambios", cargando: accion.trabajando) { intentar() }
                        .disabled(accion.trabajando)
                        .frame(maxWidth: Adaptable.anchoPanel)
                        .accessibilityIdentifier("marca.guardar")
                }
            }
        }
        .onChange(of: f) {
            accion.limpiar()
            sucio = hayCambios
            if hayCambios { guardado = false }
        }
        // Lo recién leído manda, salvo que quede algo escrito sin guardar (una parte pudo fallar).
        .onChange(of: m) { (viejo: OrgMarcaLeida, nuevo: OrgMarcaLeida) in
            if guardado || !OrgMarca.cambios(viejo, f).hay { f = OrgMarcaEscrita(nuevo) }
            sucio = OrgMarca.cambios(nuevo, f).hay
        }
        .onDisappear { sucio = false }
        .confirmationDialog("¿Cambiar la dirección de tu tienda?", isPresented: $preguntaDireccion, titleVisibility: .visible) {
            Button("Cambiar la dirección", role: .destructive) { guardar() }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text("Los enlaces que ya compartiste dejan de funcionar. Los boletos vendidos no cambian.")
        }
    }

    // MARK: Campos

    @ViewBuilder private var campos: some View {
        let faltas: [String: String] = OrgMarca.faltas(f, direccionGuardada: m.tema.subdominio)
        identidad(faltas)
        portada(faltas)
        datos(faltas)
    }

    @ViewBuilder private func identidad(_ faltas: [String: String]) -> some View {
        V4AdminTituloSeccion(titulo: "Identidad").padding(.top, V4Espacio.s3)
        MarcaPaleta(actual: OrgMarca.color(f.color)) { (hex: String) in f.color = hex }
        CampoBT(
            titulo: "Color", texto: $f.color, marcador: "#B3261E", mayusculas: .characters, corregir: false,
            error: intento || f.color.count >= 7 ? faltas["color"] : nil,
            alPerderEnfoque: { if let bueno = OrgMarca.color(f.color) { f.color = bueno } })
        V4AdminImagenDeFicha(uso: .logo, textoElegir: "Elegir logo", servicio: servicio, accion: accion, valor: $f.logo)
        if !V4AdminImagenDeFicha.esSubida(f.logo) {
            OrgCampoLiteral(titulo: "Enlace del logo", texto: $f.logo, error: intento ? faltas["logo"] : nil)
        }
        OrgCampoLiteral(titulo: "Dirección de tu tienda", texto: $f.subdominio, error: intento ? faltas["subdominio"] : nil)
    }

    @ViewBuilder private func portada(_ faltas: [String: String]) -> some View {
        V4AdminTituloSeccion(titulo: "Portada").padding(.top, V4Espacio.s3)
        CampoBT(
            titulo: "Titular", texto: $f.titular, marcador: OrgMarca.titularPorOmision, error: faltas["titular"],
            ayuda: "\(MiOrganizacion.limpio(f.titular).count) de \(OrgMarca.maximoTitular)")
            .accessibilityIdentifier("marca.titular")
        AdminEvTextoLargo(
            titulo: "Subtítulo", texto: $f.subtitulo, error: faltas["subtitulo"],
            ayuda: "\(MiOrganizacion.limpio(f.subtitulo).count) de \(OrgMarca.maximoSubtitulo)", lineasMinimas: 3, lineasMaximas: 5)
        CampoBT(
            titulo: "WhatsApp de atención", texto: $f.whatsapp, teclado: .phonePad, contenido: .telephoneNumber,
            error: intento ? faltas["whatsapp"] : nil)
    }

    @ViewBuilder private func datos(_ faltas: [String: String]) -> some View {
        V4AdminTituloSeccion(titulo: "Organización").padding(.top, V4Espacio.s3)
        CampoBT(titulo: "Nombre", texto: $f.nombre, contenido: .organizationName, mayusculas: .words, error: faltas["nombre"])
        AdminEvTextoLargo(
            titulo: "Descripción", texto: $f.descripcion, error: faltas["descripcion"], lineasMinimas: 3, lineasMaximas: 6, maximoDeLetras: 500)
        OrgCampoLiteral(titulo: "Sitio web", texto: $f.sitio, error: intento ? faltas["sitio"] : nil)
        OrgCampoLiteral(titulo: "Correo de contacto", texto: $f.correo, teclado: .emailAddress, error: intento ? faltas["correo"] : nil)
        CampoBT(titulo: "Teléfono", texto: $f.telefono, teclado: .phonePad, contenido: .telephoneNumber, error: faltas["telefono"])
    }

    // MARK: Guardar

    private func intentar() {
        intento = true
        if let primera = OrgMarca.faltas(f, direccionGuardada: m.tema.subdominio).values.sorted().first {
            // El campo puede haber quedado fuera de la vista: el pie lo dice.
            accion.error = primera
            return
        }
        if OrgMarca.rompeEnlaces(m.tema, f) { preguntaDireccion = true } else { guardar() }
    }

    private func guardar() {
        let escrita: OrgMarcaEscrita = f
        let original: OrgMarcaLeida = m
        Task {
            let bien: Bool = await accion.correr { try await servicio.guardarMarca(org, propia: propia, original, escrita) }
            if bien {
                intento = false
                sucio = false
                guardado = true
            }
            // También tras un fallo a medias: lo que sí quedó guardado se tiene que ver.
            recargar()
        }
    }
}

/// Los colores sugeridos, de cuatro en cuatro; el elegido lleva una palomita.
private struct MarcaPaleta: View {
    @Environment(\.piel) private var piel
    let actual: String?
    let elegir: (String) -> Void

    private let columnas: [GridItem] = Array(repeating: GridItem(.flexible(), spacing: V4Espacio.s2), count: 4)

    var body: some View {
        LazyVGrid(columns: columnas, spacing: V4Espacio.s2) {
            ForEach(OrgMarca.sugeridos) { (s: OrgColor) in
                muestra(s, elegido: s.hex == actual)
            }
        }
    }

    private func muestra(_ s: OrgColor, elegido: Bool) -> some View {
        let forma = RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
        return Button {
            Haptica.toque(.light)
            elegir(s.hex)
        } label: {
            ZStack {
                forma.fill(V4ColorDeTienda.color(s.hex))
                if elegido {
                    V4Glifo("check", .negrita, tam: 22).foregroundStyle(V4ColorDeTienda.letra(sobre: s.hex))
                }
            }
            .frame(height: 56)
            .overlay(forma.strokeBorder(elegido ? piel.v4.tx : piel.v4.line, lineWidth: elegido ? 3 : 1))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityLabel(s.nombre)
        .accessibilityAddTraits(elegido ? .isSelected : [])
    }
}

/// La tienda a escala de teléfono, armada con lo escrito y no con lo guardado. Siempre clara, como la tienda.
private struct MarcaVistaPrevia: View {
    @Environment(\.piel) private var piel
    let f: OrgMarcaEscrita
    let foto: String?

    private var hex: String { OrgMarca.color(f.color) ?? OrgMarca.colorPorOmision }

    private func o(_ texto: String, _ respaldo: String) -> String {
        let t: String = MiOrganizacion.limpio(texto)
        return t.isEmpty ? respaldo : t
    }

    var body: some View {
        let forma = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        VStack(spacing: 0) {
            barra
            portada
            if let whatsapp = OrgMarca.whatsapp(f.whatsapp) {
                Text("WhatsApp \(OrgMarca.whatsappLegible(whatsapp))")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(Color.black)
                    .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                    .padding(.horizontal, V4Espacio.s4)
            }
        }
        .background(Color.white)
        .clipShape(forma)
        .overlay(forma.strokeBorder(piel.v4.line, lineWidth: 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Vista previa de la tienda: \(o(f.titular, OrgMarca.titularPorOmision))")
    }

    private var barra: some View {
        let nombre: String = o(f.nombre, "Tu tienda")
        return HStack(spacing: V4Espacio.s3) {
            ZStack {
                Circle().fill(V4ColorDeTienda.color(hex))
                Text(String(nombre.prefix(1)).uppercased())
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(V4ColorDeTienda.letra(sobre: hex))
                if let url = Configuracion.urlImagen(f.logo) {
                    AsyncImage(url: url) { (imagen: Image) in
                        imagen.resizable().scaledToFit().background(Color.white)
                    } placeholder: {
                        Color.clear
                    }
                }
            }
            .frame(width: 32, height: 32)
            .clipShape(Circle())
            Text(nombre).font(V4Rol.fuerte.font).foregroundStyle(Color.black).lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, V4Espacio.s4)
        .frame(minHeight: 56)
    }

    private var portada: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Text(o(f.titular, OrgMarca.titularPorOmision))
                .font(V4Rol.cifraM.font)
                .foregroundStyle(Color.white)
                .lineLimit(3)
            Text(o(f.subtitulo, OrgMarca.subtituloPorOmision))
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(Color.white.opacity(0.92))
                .lineLimit(3)
            Text("Ver eventos")
                .font(V4Rol.fuerte.font)
                .foregroundStyle(V4ColorDeTienda.letra(sobre: hex))
                .padding(.horizontal, V4Espacio.s5)
                .frame(minHeight: 44)
                .background(Capsule(style: .continuous).fill(V4ColorDeTienda.color(hex)))
                .padding(.top, V4Espacio.s1)
        }
        .padding(V4Espacio.s4)
        .frame(maxWidth: .infinity, minHeight: 220, alignment: .bottomLeading)
        .background {
            ZStack {
                Color.black
                if let url = Configuracion.urlImagen(foto) {
                    AsyncImage(url: url) { (imagen: Image) in
                        imagen.resizable().scaledToFill()
                    } placeholder: {
                        Color.clear
                    }
                }
                LinearGradient(colors: [Color.black.opacity(0.3), Color.black.opacity(0.82)], startPoint: .top, endPoint: .bottom)
            }
        }
        .clipped()
    }
}
