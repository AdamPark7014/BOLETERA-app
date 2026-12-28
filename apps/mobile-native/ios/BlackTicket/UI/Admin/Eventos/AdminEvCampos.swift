import PhotosUI
import SwiftUI
import UIKit

// Los campos que comparten crear y editar un evento: fecha y hora en la zona del recinto, recinto y cartel. Cada pantalla de
// M-EVENTOS los usa tal cual, para que una fecha se escriba igual en todos lados y un error se vea igual debajo de cada campo.

// MARK: Marco de un campo propio

/// La caja de un campo que abre una hoja (fecha, recinto): título arriba, valor adentro, error o ayuda debajo.
struct AdminEvCajaDeCampo<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var error: String? = nil
    var ayuda: String? = nil
    var accion: () -> Void
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(titulo)
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(colores.text2)
            Button(action: accion) {
                HStack(spacing: Esp.s) {
                    contenido()
                        .frame(maxWidth: .infinity, alignment: .leading)
                    IconoBT("ph_caret_right", tam: 16)
                        .foregroundStyle(colores.text3)
                }
                .padding(.horizontal, Esp.m)
                .frame(minHeight: BtTamano.fila)
                .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous)
                        .stroke(error == nil ? colores.line : colores.danger, lineWidth: 1)
                )
                .contentShape(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
            }
            .buttonStyle(EstiloPresionado())
            if let error, !error.isEmpty {
                Text(error)
                    .font(BtFuente.captionSemibold)
                    .foregroundStyle(colores.danger)
                    .fixedSize(horizontal: false, vertical: true)
            } else if let ayuda, !ayuda.isEmpty {
                Text(ayuda)
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(colores.text3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

// MARK: Fecha y hora

/// Día y hora de un evento, en la hora DEL RECINTO. `texto` es «AAAA-MM-DDTHH:mm» (vacío = sin fecha); la persona lo elige con
/// el calendario del teléfono. Con `opcional` aparece «Quitar la fecha».
struct AdminEvCampoFecha: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @Binding var texto: String
    /// La zona del recinto; `nil` = Ciudad de México.
    var zonaId: String? = nil
    var opcional = false
    var error: String? = nil
    var ayuda: String? = nil
    /// Lo que se ve cuando no hay fecha («Elegir día y hora»).
    var marcador = "Elegir día y hora"

    @State private var abierto = false

    var body: some View {
        AdminEvCajaDeCampo(titulo: titulo, error: error, ayuda: ayuda, accion: { abierto = true }) {
            if AdminEvFecha.esValida(texto) {
                Text(AdminEvFecha.etiqueta(texto))
                    .font(BtFuente.calloutSemibold)
                    .foregroundStyle(piel.bt.text1)
            } else {
                Text(marcador)
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(piel.bt.text3)
            }
        }
        .sheet(isPresented: $abierto) {
            AdminEvSelectorDeFecha(titulo: titulo, texto: $texto, zonaId: zonaId, opcional: opcional)
        }
        .accessibilityElement(children: .contain)
    }
}

/// La hoja con el calendario y la hora. «Listo» guarda; cerrar con la X no cambia nada.
struct AdminEvSelectorDeFecha: View {
    @Environment(\.dismiss) private var cerrar
    let titulo: String
    @Binding var texto: String
    var zonaId: String? = nil
    var opcional = false

    @State private var fecha: Date = Date()

    private var zona: TimeZone { AdminEvFecha.zona(zonaId) }

    private var calendario: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zona
        c.locale = Locale(identifier: "es_MX")
        return c
    }

    var body: some View {
        AdminHojaMarco(titulo: titulo, subtitulo: "Hora de \(nombreDeLaZona)") {
            DatePicker("", selection: $fecha, displayedComponents: [.date, .hourAndMinute])
                .datePickerStyle(.graphical)
                .labelsHidden()
                .environment(\.calendar, calendario)
                .environment(\.timeZone, zona)
                .environment(\.locale, Locale(identifier: "es_MX"))
            BotonBT(titulo: "Listo") {
                texto = AdminEvFecha.deFecha(fecha, zonaId: zonaId)
                cerrar()
            }
            if opcional && !texto.isEmpty {
                BotonBT(titulo: "Quitar la fecha", estilo: .texto) {
                    texto = ""
                    cerrar()
                }
            }
        }
        .onAppear {
            if let existente = AdminEvFecha.aFecha(texto, zonaId: zonaId) {
                fecha = existente
            }
        }
    }

    /// «Ciudad de México» y no «America/Mexico_City».
    private var nombreDeLaZona: String {
        zona.localizedName(for: .standard, locale: Locale(identifier: "es_MX")) ?? zona.identifier
    }
}

// MARK: Recinto

/// El recinto de un evento, elegido de la lista de la organización. `alVerRecintos` (opcional) agrega «Recintos y mapas» al pie de
/// la lista para crear uno nuevo o revisar su mapa.
struct AdminEvCampoRecinto: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let recintos: [AdminEvRecinto]
    @Binding var seleccion: String
    var error: String? = nil
    var ayuda: String? = nil
    var alVerRecintos: (() -> Void)? = nil

    @State private var abierto = false

    private var elegido: AdminEvRecinto? {
        recintos.first(where: { (r: AdminEvRecinto) -> Bool in r.id == seleccion })
    }

    var body: some View {
        AdminEvCajaDeCampo(titulo: titulo, error: error, ayuda: ayuda, accion: { abierto = true }) {
            if let r = elegido {
                VStack(alignment: .leading, spacing: 2) {
                    Text(r.nombre)
                        .font(BtFuente.calloutSemibold)
                        .foregroundStyle(piel.bt.text1)
                    let detalle: String = [r.subtitulo, r.textoDelMapa].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
                    Text(detalle)
                        .font(BtFuente.captionSemibold)
                        .foregroundStyle(piel.bt.text2)
                }
            } else {
                Text(recintos.isEmpty ? "No hay recintos todavía" : "Elegir recinto")
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(piel.bt.text3)
            }
        }
        .sheet(isPresented: $abierto) {
            AdminEvListaDeRecintos(recintos: recintos, seleccion: $seleccion, alVerRecintos: alVerRecintos)
        }
    }
}

struct AdminEvListaDeRecintos: View {
    @Environment(\.dismiss) private var cerrar
    let recintos: [AdminEvRecinto]
    @Binding var seleccion: String
    var alVerRecintos: (() -> Void)? = nil

    private func fila(_ r: AdminEvRecinto) -> DatosFila {
        var d = DatosFila(titulo: r.nombre)
        d.subtitulo = [r.subtitulo, r.textoDelMapa].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
        d.subtituloCompleto = true
        d.chevron = false
        d.marcada = seleccion == r.id
        d.accion = {
            seleccion = r.id
            cerrar()
        }
        return d
    }

    var body: some View {
        AdminHojaMarco(titulo: "Elige el recinto", subtitulo: "Solo los de tu organización") {
            if recintos.isEmpty {
                AdminV2Aviso(texto: "Todavía no hay recintos. Crea uno en «Recintos y mapas» y vuelve aquí.", tipo: .info)
            } else {
                GrupoBT(filas: recintos.map { (r: AdminEvRecinto) -> DatosFila in fila(r) })
            }
            if let alVerRecintos {
                BotonBT(titulo: "Recintos y mapas", estilo: .secundario, icono: "ph_map_trifold") {
                    cerrar()
                    alVerRecintos()
                }
            }
        }
    }
}

// MARK: Cartel

/// El cartel (o una foto) que se manda a la IA o al arte: se elige de la fototeca, se reduce a lo que cabe en el servidor y se
/// enseña. `imagen` es lo que se manda; `vista` es lo que se dibuja.
struct AdminEvCampoCartel: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var ayuda: String? = nil
    @Binding var imagen: AdminEvImagen?
    @Binding var vista: UIImage?
    /// Texto del botón cuando todavía no hay imagen («Elegir el cartel»).
    var textoDelBoton = "Elegir una imagen"

    @State private var elegida: PhotosPickerItem?
    @State private var leyendo = false
    @State private var problema: String?

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(titulo)
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(colores.text2)
            if let vista {
                HStack(alignment: .top, spacing: Esp.m) {
                    Image(uiImage: vista)
                        .resizable()
                        .scaledToFill()
                        .frame(width: 84, height: 112)
                        .clipShape(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous).stroke(colores.hairline, lineWidth: 1))
                        .accessibilityLabel("Vista del cartel elegido")
                    VStack(alignment: .leading, spacing: Esp.s) {
                        PhotosPicker(selection: $elegida, matching: .images) {
                            AdminV2EtiquetaBoton(texto: "Cambiar la imagen", icono: "ph_camera")
                        }
                        BotonBT(titulo: "Quitar", estilo: .texto, icono: "ph_trash") {
                            imagen = nil
                            self.vista = nil
                            elegida = nil
                        }
                    }
                }
            } else {
                PhotosPicker(selection: $elegida, matching: .images) {
                    AdminV2EtiquetaBoton(texto: leyendo ? "Preparando la imagen…" : textoDelBoton, icono: "ph_camera", cargando: leyendo)
                }
                .disabled(leyendo)
            }
            if let problema {
                Text(problema)
                    .font(BtFuente.captionSemibold)
                    .foregroundStyle(colores.danger)
                    .fixedSize(horizontal: false, vertical: true)
            } else if let ayuda, !ayuda.isEmpty {
                Text(ayuda)
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(colores.text3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .onChange(of: elegida) { (_: PhotosPickerItem?, nuevo: PhotosPickerItem?) in
            guard let nuevo else { return }
            Task { await leer(nuevo) }
        }
    }

    private func leer(_ item: PhotosPickerItem) async {
        leyendo = true
        problema = nil
        defer { leyendo = false }
        do {
            guard let datos = try await item.loadTransferable(type: Data.self), let foto = UIImage(data: datos) else {
                problema = "No pudimos abrir esa imagen. Elige otra."
                return
            }
            guard let lista = AdminEvImagenLogica.preparar(foto) else {
                problema = "La imagen pesa demasiado aun reducida. Elige otra."
                return
            }
            imagen = lista
            vista = foto
        } catch {
            problema = "No pudimos abrir esa imagen. Elige otra."
        }
    }
}

// MARK: Pasos

/// Una barra de pasos para el flujo a mano: «Paso 2 de 4 · Fecha y recinto».
struct AdminEvBarraDePasos: View {
    @Environment(\.piel) private var piel
    let actual: Int
    let nombres: [String]

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.s) {
            HStack(spacing: 6) {
                ForEach(0..<nombres.count, id: \.self) { (i: Int) in
                    Capsule()
                        .fill(i <= actual ? colores.gold : colores.surface3)
                        .frame(height: 4)
                }
            }
            .accessibilityHidden(true)
            let nombre: String = actual >= 0 && actual < nombres.count ? nombres[actual] : ""
            Text("Paso \(actual + 1) de \(nombres.count) · \(nombre)")
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(colores.text2)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Paso \(actual + 1) de \(nombres.count)")
    }
}

// MARK: Texto largo

/// Un campo de texto de varias líneas (la descripción): mismo borde y etiqueta fija que `CampoBT`.
struct AdminEvTextoLargo: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @Binding var texto: String
    var error: String? = nil
    var ayuda: String? = nil
    var lineasMinimas = 4
    var lineasMaximas = 10
    var maximoDeLetras: Int? = nil
    @FocusState private var enfocado: Bool

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(titulo)
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(error == nil ? colores.text2 : colores.danger)
                .v4ListoAlEscribir(enfocado) { enfocado = false }
            TextField("", text: $texto, axis: .vertical)
                .focused($enfocado)
                .lineLimit(lineasMinimas...max(lineasMinimas, lineasMaximas))
                .font(BtLetra.body.v4Font)
                .foregroundStyle(colores.text1)
                .tint(colores.gold)
                .padding(Esp.m)
                .frame(minHeight: BtTamano.campo, alignment: .topLeading)
                .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous)
                        .stroke(error == nil ? colores.line : colores.danger, lineWidth: 1)
                )
                .onChange(of: texto) { (_: String, nuevo: String) in
                    if let tope = maximoDeLetras, nuevo.count > tope { texto = String(nuevo.prefix(tope)) }
                }
            if let abajo = (error ?? ayuda), !abajo.isEmpty {
                Text(abajo)
                    .font(error == nil ? BtFuente.calloutMedium : BtFuente.captionSemibold)
                    .foregroundStyle(error == nil ? colores.text3 : colores.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

// MARK: Categoría

/// Las once categorías del panel como chips que se acomodan en renglones.
struct AdminEvChipsDeCategoria: View {
    @Environment(\.piel) private var piel
    let elegida: String
    var habilitado = true
    var alElegir: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Categoría")
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(piel.bt.text2)
            AdminFlujoChips(espacio: Esp.s) {
                ForEach(AdminEvCategorias.todas) { (c: AdminEvCategoria) in
                    ChipBT(titulo: c.etiqueta, elegido: c.clave == elegida.uppercased()) {
                        if habilitado { alElegir(c.clave) }
                    }
                }
            }
        }
    }
}

// MARK: Interruptor

/// Una fila de 56 pt con interruptor: «Se puede revender», «Reembolsable».
struct AdminEvFilaConInterruptor: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var subtitulo: String? = nil
    @Binding var valor: Bool
    var habilitado = true

    var body: some View {
        let colores: BtColores = piel.bt
        Toggle(isOn: $valor) {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .font(BtFuente.calloutSemibold)
                    .foregroundStyle(colores.text1)
                if let subtitulo, !subtitulo.isEmpty {
                    Text(subtitulo)
                        .font(BtFuente.calloutMedium)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .tint(piel.v4.ok)
        .disabled(!habilitado)
        .padding(.horizontal, Esp.m)
        .padding(.vertical, Esp.s)
        .frame(minHeight: BtTamano.fila)
        .background(colores.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }
}

// MARK: Tarjeta y pie fijo

/// Una tarjeta de formulario con su título; los campos van dentro, separados por 16 pt.
struct AdminEvTarjeta<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var subtitulo: String? = nil
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.m) {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .btRol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .accessibilityAddTraits(.isHeader)
                if let subtitulo, !subtitulo.isEmpty {
                    Text(subtitulo)
                        .font(BtFuente.calloutMedium)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            contenido()
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }
}

/// La barra fija de abajo de una pantalla completa: el botón de seguir o crear siempre a la vista. Se pone con
/// `.safeAreaInset(edge: .bottom) { AdminEvPieFijo { … } }`.
struct AdminEvPieFijo<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(spacing: Esp.s) {
            contenido()
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.m)
        .padding(.bottom, Esp.s)
        .frame(maxWidth: .infinity)
        // La lista se funde al llegar al pie, como en el resto de la app: sin raya ni corte a secas.
        .v4PieFundido(fondo: colores.canvas)
    }
}
