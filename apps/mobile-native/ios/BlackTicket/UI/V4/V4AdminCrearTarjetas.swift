import PhotosUI
import SwiftUI
import UIKit

// Administración v4 · Crear evento: las tarjetas del borrador (arte, datos, fecha y recinto, zonas y precios, artistas y más fechas,
// «así queda»). Las mismas tarjetas arman la revisión del borrador de la IA (todas juntas) y el paso a paso (una por paso). Leen y
// escriben el mismo `AdminEvCrearModelo`; cada falta se dice junto a su campo, como en Android.

// MARK: Botones chicos

/// Un botón de solo letra con glifo (champaña): «Cambiar», «Subir cartel», «Ver o editar el mapa del recinto».
struct V4AdminBotonTexto: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var glifo: String? = nil
    var peligro = false
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                if let glifo {
                    V4Glifo(glifo, .regular, tam: 20)
                }
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(peligro ? c.bad : c.goldText)
            .frame(minHeight: V4Espacio.toqueMinimo, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityLabel(titulo)
    }
}

/// Un glifo solo en un cuadro de 44 pt (el bote de basura de una zona o una función).
struct V4AdminBotonIcono: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let etiqueta: String
    var peligro = false
    let accion: () -> Void

    var body: some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            V4Glifo(glifo, .regular, tam: 22)
                .foregroundStyle(peligro ? piel.v4.bad : piel.v4.tx2)
                .frame(width: V4Espacio.toqueMinimo, height: V4Espacio.toqueMinimo)
                .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel(etiqueta)
    }
}

// MARK: Elegir el cartel

/// Abre la fototeca, reduce la imagen a lo que cabe en el servidor y la deja en el modelo como el cartel del evento.
struct V4AdminSelectorDeCartel: ViewModifier {
    let modelo: AdminEvCrearModelo
    @Binding var presentado: Bool
    @Binding var problema: String?
    @Binding var leyendo: Bool
    @State private var elegida: PhotosPickerItem?

    func body(content: Content) -> some View {
        content
            .photosPicker(isPresented: $presentado, selection: $elegida, matching: .images)
            .onChange(of: elegida) { (_: PhotosPickerItem?, nuevo: PhotosPickerItem?) in
                guard let nuevo else { return }
                Task { await leer(nuevo) }
            }
    }

    @MainActor private func leer(_ item: PhotosPickerItem) async {
        leyendo = true
        problema = nil
        defer {
            leyendo = false
            elegida = nil
        }
        do {
            guard let datos = try await item.loadTransferable(type: Data.self), let foto = UIImage(data: datos) else {
                problema = "No pudimos abrir esa imagen. Elige otra."
                return
            }
            guard let lista = AdminEvImagenLogica.preparar(foto) else {
                problema = "La imagen pesa demasiado aun reducida. Elige otra."
                return
            }
            modelo.cartel = lista
            modelo.cartelVista = foto
        } catch {
            problema = "No pudimos abrir esa imagen. Elige otra."
        }
    }
}

// MARK: Arte del evento

/// El arte del borrador: con cartel subido se ve el cartel; sin él, el cuadro del color del evento y lo que va a pasar (el arte se
/// arma con el evento ya creado, desde la pantalla final).
@MainActor
struct V4AdminBorradorArte: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    @State private var mostrarSelector = false
    @State private var problema: String? = nil
    @State private var leyendo = false

    var body: some View {
        let c: V4Colores = piel.v4
        let conCartel: Bool = modelo.cartelVista != nil
        V4Tarjeta(relleno: V4Espacio.s5) {
            V4FilaAdaptable(alineacion: .top, espacio: V4Espacio.s4) {
                poster(c)
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    if conCartel {
                        V4Chip(texto: "Cartel subido", glifo: "check-circle", tono: .ok)
                    } else {
                        V4Chip(texto: "Arte automático", glifo: "sparkle", tono: .info)
                    }
                    Text("Arte del evento")
                        .v4(.seccion)
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    Text(
                        conCartel
                            ? "Tu cartel queda como el arte del evento."
                            : "Se arma al crear el evento."
                    )
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                    botones(conCartel)
                    if let problema {
                        Text(problema)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.bad)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .modifier(V4AdminSelectorDeCartel(modelo: modelo, presentado: $mostrarSelector, problema: $problema, leyendo: $leyendo))
    }

    @ViewBuilder private func poster(_ c: V4Colores) -> some View {
        if let vista = modelo.cartelVista {
            Image(uiImage: vista)
                .resizable()
                .scaledToFill()
                .frame(width: 104, height: 139)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                .v4Sombra(2, radio: 14, c)
                .accessibilityLabel("Vista del cartel elegido")
        } else {
            V4AdminCartel(arte: nil, imagen: nil, ancho: 104, radio: 14, conFecha: false)
                .v4Sombra(1, radio: 14, c)
        }
    }

    @ViewBuilder private func botones(_ conCartel: Bool) -> some View {
        if leyendo {
            HStack(spacing: V4Espacio.s2) {
                ProgressView()
                Text("Preparando la imagen…")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(piel.v4.tx2)
            }
            .frame(minHeight: V4Espacio.toqueMinimo)
        } else if conCartel {
            HStack(spacing: V4Espacio.s5) {
                V4AdminBotonTexto(titulo: "Cambiar") { mostrarSelector = true }
                V4AdminBotonTexto(titulo: "Quitar", peligro: true) {
                    modelo.cartel = nil
                    modelo.cartelVista = nil
                }
            }
        } else {
            V4AdminBotonTexto(titulo: "Subir cartel", glifo: "cloud-arrow-up") { mostrarSelector = true }
        }
    }
}

// MARK: Datos del evento

@MainActor
struct V4AdminBorradorDatos: View {
    let modelo: AdminEvCrearModelo

    var body: some View {
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let errorDelTitulo: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .titulo, mostrar: modelo.mostrarFaltas)
        V4AdminCrearTarjeta(titulo: "Datos del evento") {
            V4AdminCampoTexto(
                titulo: "Título", texto: modelo.enlace(\.titulo), error: errorDelTitulo,
                origen: V4AdminCrearLogica.origen(b, ["title"]), mayusculas: .words)
            V4AdminChipsCategoria(elegida: b.categoria, origen: V4AdminCrearLogica.origen(b, ["category"])) { (clave: String) in
                modelo.borrador.categoria = clave
            }
            V4AdminCampoLargo(
                titulo: "Descripción (opcional)", texto: modelo.enlace(\.descripcion),
                marcador: "Qué va a pasar, quién se presenta y qué debe saber quien compra.",
                lineasMinimas: 3, lineasMaximas: 8, maximoDeLetras: 4000)
            V4AdminCampoTexto(
                titulo: "Edad mínima (opcional)", texto: modelo.enlaceDeLaEdad, ayuda: "Déjalo vacío si entra todo público.",
                origen: V4AdminCrearLogica.origen(b, ["minAge"]), teclado: .numberPad)
        }
    }
}

// MARK: Fecha y recinto

@MainActor
struct V4AdminBorradorFecha: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    var ancho = false
    var alVerRecintos: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let mostrar: Bool = modelo.mostrarFaltas
        let zona: String? = modelo.recintoElegido?.zonaHoraria
        let errorInicio: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .inicio, mostrar: mostrar)
        let errorPuertas: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .puertas, mostrar: mostrar)
        let errorFin: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .fin, mostrar: mostrar)
        let errorVenta: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .abreVenta, mostrar: mostrar)
        let errorRecinto: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .recinto, mostrar: mostrar)
        // Dos fechas por renglón solo si a cada una le tocan 230 pt: en la mitad de un iPad vertical van de una en una.
        let columnas: [GridItem] = [
            GridItem(.adaptive(minimum: 230), spacing: V4Espacio.s4, alignment: .top),
        ]
        V4AdminCrearTarjeta(titulo: "Fecha y recinto", subtitulo: ancho ? nil : "Las horas son las del recinto.") {
            let fechas = Group {
                V4AdminCampoFecha(
                    titulo: "Empieza", texto: modelo.enlace(\.inicio), zonaId: zona, error: errorInicio,
                    origen: V4AdminCrearLogica.origen(b, ["date", "startDate"]))
                V4AdminCampoFecha(
                    titulo: "Abren puertas", texto: modelo.enlace(\.puertas), zonaId: zona, opcional: true,
                    error: errorPuertas, origen: V4AdminCrearLogica.origen(b, ["doors", "doorsAt"]), marcador: "Sin definir")
                V4AdminCampoFecha(
                    titulo: "Termina", texto: modelo.enlace(\.fin), zonaId: zona, opcional: true,
                    error: errorFin, origen: V4AdminCrearLogica.origen(b, ["endDate", "end"]), marcador: "Sin fin")
                V4AdminCampoFecha(
                    titulo: "Abre la venta", texto: modelo.enlace(\.abreVenta), zonaId: zona, opcional: true,
                    error: errorVenta,
                    origen: V4AdminCrearLogica.origen(b, ["salesStart", "saleStart", "onSaleAt"]), marcador: "Al publicar")
            }
            if ancho {
                LazyVGrid(columns: columnas, alignment: .leading, spacing: V4Espacio.s4) { fechas }
            } else {
                fechas
            }
            recinto(c, error: errorRecinto, origen: V4AdminCrearLogica.origen(b, ["venue"]))
        }
    }

    @ViewBuilder private func recinto(_ c: V4Colores, error: String?, origen: String?) -> some View {
        if modelo.recintosCargando && modelo.recintos.isEmpty {
            HStack(spacing: V4Espacio.s2) {
                ProgressView()
                Text("Cargando tus recintos…")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
            }
            .frame(minHeight: V4Espacio.toque)
        } else if let fallo = modelo.errorDeRecintos, modelo.recintos.isEmpty {
            V4AdminAvisoCaja(lineas: ["No se pudieron cargar los recintos. " + fallo], tono: .malo)
            V4AdminBotonConGlifo(titulo: "Reintentar", glifo: "arrow-clockwise", peso: .relleno, estilo: .secundario) {
                Task { await modelo.cargarRecintos(api: api, silencioso: false) }
            }
        } else {
            if let nota = AdminEvCrearReglas.notaDeRecinto(modelo.borrador) {
                V4AdminAvisoCaja(lineas: [nota], tono: .aviso)
            }
            V4AdminCampoRecinto(
                titulo: "Recinto", recintos: modelo.recintos, seleccion: modelo.enlaceDelRecinto, error: error,
                ayuda: modelo.recintos.isEmpty
                    ? "Esta organización todavía no tiene recintos. Créalos en Recintos y vuelve." : nil,
                origen: origen, alVerRecintos: alVerRecintos)
            botonesDelRecinto
        }
    }

    @ViewBuilder private var botonesDelRecinto: some View {
        if let alVerRecintos {
            if let elegido = modelo.recintoElegido {
                V4AdminBotonTexto(
                    titulo: elegido.tieneMapa ? "Ver o editar el mapa del recinto" : "Crear el mapa del recinto",
                    glifo: "map-trifold"
                ) { alVerRecintos() }
            } else if modelo.recintos.isEmpty {
                V4AdminBotonConGlifo(titulo: "Recintos y mapas", glifo: "map-trifold", peso: .relleno, estilo: .secundario) {
                    alVerRecintos()
                }
            }
        }
        if modelo.recintos.isEmpty {
            V4AdminBotonTexto(titulo: "Actualizar los recintos", glifo: "arrow-clockwise") {
                Task { await modelo.cargarRecintos(api: api, silencioso: false) }
            }
        }
    }
}

// MARK: Zonas y precios

@MainActor
struct V4AdminBorradorZonas: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo

    var body: some View {
        // El recinto tiene plano: sus zonas ya se saben y solo falta el precio de cada una.
        switch modelo.lecturaDelPlano {
        case .leyendo, .fallo:
            V4AdminPreciosDelPlano(modelo: modelo).id(modelo.borrador.recintoId)
        default:
            if modelo.borrador.preciosPorPlano {
                V4AdminPreciosDelPlano(modelo: modelo).id(modelo.borrador.recintoId)
            } else {
                escritasAMano
            }
        }
    }

    private var escritasAMano: some View {
        let c: V4Colores = piel.v4
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let mostrar: Bool = modelo.mostrarFaltas
        let aforo: Int = modelo.recintoElegido?.aforo ?? 0
        let hayZonaSinCupo: Bool = V4AdminCrearLogica.hayZonaSinCupo(b.zonas)
        let cupo: String? = V4AdminCrearLogica.cupoEnMarkdown(total: b.cupoTotal, aforo: aforo)
        let errorGeneral: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .zonas, mostrar: mostrar)
        return V4AdminCrearTarjeta(titulo: "Zonas y precios") {
            ForEach(b.zonas) { (z: AdminEvZonaBorrador) in
                let posicion: Int = b.zonas.firstIndex(where: { (x: AdminEvZonaBorrador) -> Bool in x.id == z.id }) ?? 0
                let errorDeLaZona: String? = AdminEvCrearReglas.mensajeDe(
                    faltas, campo: .zonas, indice: posicion, mostrar: mostrar)
                V4AdminFilaDeZona(modelo: modelo, zona: z, numero: posicion + 1, error: errorDeLaZona)
            }
            if let errorGeneral {
                Text(errorGeneral)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.bad)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let cupo {
                Text(LocalizedStringKey(cupo))
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if hayZonaSinCupo && !mostrar {
                // Antes de apretar «Crear evento» ya se dice qué falta; después, cada zona lo dice en rojo en su fila.
                Text(V4AdminCrearLogica.faltaElCupo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.warn)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if hayZonaSinCupo && aforo > 0 {
                V4AdminBotonConGlifo(
                    titulo: "Repartir el aforo del recinto", glifo: "arrows-left-right", peso: .relleno, estilo: .tonal
                ) { modelo.repartirAforo() }
            }
            if b.zonas.count < AdminEvRevision.maximoDeZonas {
                V4AdminBotonConGlifo(titulo: "Agregar zona", glifo: "plus", peso: .regular, estilo: .tonal) {
                    modelo.agregarZona()
                }
            }
            if !b.notaDePrecios.isEmpty {
                V4AdminAvisoCaja(lineas: [b.notaDePrecios], tono: .info)
            }
        }
    }
}

/// Una zona: cerrada es una fila con su color, su cupo y su precio; abierta (lápiz) deja cambiar nombre, precio y cupo. El precio se
/// escribe en un texto propio (para que «650.» no se borre a medias) y pasa al borrador ya como número.
@MainActor
struct V4AdminFilaDeZona: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Environment(\.accessibilityReduceMotion) private var reducirMovimiento
    let modelo: AdminEvCrearModelo
    let zonaId: UUID
    let numero: Int
    let error: String?
    @State private var precio: String
    @State private var abierta: Bool

    init(modelo: AdminEvCrearModelo, zona: AdminEvZonaBorrador, numero: Int, error: String?) {
        self.modelo = modelo
        self.zonaId = zona.id
        self.numero = numero
        self.error = error
        _precio = State(initialValue: zona.precio > 0 ? AdminEvNumero.sinCerosDeMas(zona.precio) : "")
        let sinNombre: Bool = zona.nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        _abierta = State(initialValue: error != nil || sinNombre || zona.precio <= 0)
    }

    private var zonaActual: AdminEvZonaBorrador? {
        modelo.borrador.zonas.first(where: { (z: AdminEvZonaBorrador) -> Bool in z.id == zonaId })
    }

    private var enlaceDelNombre: Binding<String> {
        Binding<String>(
            get: { zonaActual?.nombre ?? "" },
            set: { (nuevo: String) in
                modelo.cambiarZona(zonaId) { (z: inout AdminEvZonaBorrador) in z.nombre = nuevo }
            })
    }

    private var enlaceDelPrecio: Binding<String> {
        Binding<String>(
            get: { precio },
            set: { (nuevo: String) in
                let limpio: String = AdminEvCrearReglas.limpiarPrecio(nuevo)
                precio = limpio
                let valor: Double = AdminEvNumero.leer(limpio) ?? 0
                modelo.cambiarZona(zonaId) { (z: inout AdminEvZonaBorrador) in z.precio = valor }
            })
    }

    private var enlaceDelCupo: Binding<String> {
        Binding<String>(
            get: {
                if let cupo = zonaActual?.cupo { return String(cupo) }
                return ""
            },
            set: { (nuevo: String) in
                let digitos: String = AdminEvCrearReglas.soloDigitos(nuevo, maximo: 6)
                let n: Int = Int(digitos) ?? 0
                let valor: Int? = n > 0 ? n : nil
                modelo.cambiarZona(zonaId) { (z: inout AdminEvZonaBorrador) in z.cupo = valor }
            })
    }

    private func alternar() {
        if reducirMovimiento {
            abierta.toggle()
        } else {
            withAnimation(V4Mov.suave) { abierta.toggle() }
        }
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let color: Color = V4AdminCrearLogica.colorDeZona(numero - 1)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        VStack(alignment: .leading, spacing: 0) {
            if abierta {
                editor(c, color)
            } else {
                resumen(c, color)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(c.bg, in: forma)
        .overlay(forma.strokeBorder(error == nil ? c.line : c.bad, lineWidth: error == nil ? 1 : 2))
    }

    private func resumen(_ c: V4Colores, _ color: Color) -> some View {
        let z: AdminEvZonaBorrador? = zonaActual
        let nombre: String = (z?.nombre ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let precioTexto: String = (z?.precio ?? 0) > 0 ? Formato.pesos(z?.precio ?? 0) : "Sin precio"
        return Button {
            Haptica.toque(.light)
            alternar()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                Circle().fill(color).frame(width: 14, height: 14).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(nombre.isEmpty ? "Zona sin nombre" : nombre)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(V4AdminCrearLogica.textoDeLugares(z?.cupo))
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(precioTexto)
                    .v4(.cifraS)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                V4Glifo("pencil-simple", .regular, tam: 22)
                    .foregroundStyle(c.tx2)
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minHeight: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Zona \(numero): \(nombre.isEmpty ? "sin nombre" : nombre), \(precioTexto). Toca para editar")
    }

    private func editor(_ c: V4Colores, _ color: Color) -> some View {
        let disposicion: AnyLayout = tamanoLetra.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s3))
            : AnyLayout(HStackLayout(alignment: .top, spacing: V4Espacio.s3))
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(spacing: V4Espacio.s3) {
                Button {
                    Haptica.toque(.light)
                    alternar()
                } label: {
                    HStack(spacing: V4Espacio.s3) {
                        Circle().fill(color).frame(width: 14, height: 14).accessibilityHidden(true)
                        Text("Zona \(numero)")
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx2)
                    }
                    .frame(minHeight: V4Espacio.toqueMinimo, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
                .accessibilityLabel("Cerrar la zona \(numero)")
                .frame(maxWidth: .infinity, alignment: .leading)
                V4AdminBotonIcono(glifo: "trash", etiqueta: "Quitar la zona \(numero)", peligro: true) {
                    modelo.quitarZona(zonaId)
                }
            }
            V4AdminCampoTexto(
                titulo: "Nombre (General, VIP, Palco…)", texto: enlaceDelNombre, mayusculas: .words, sobreHueco: true)
            disposicion {
                V4AdminCampoTexto(
                    titulo: "Precio (MXN)", texto: enlaceDelPrecio, marcador: "0", teclado: .decimalPad, sobreHueco: true)
                V4AdminCampoTexto(
                    titulo: "Cupo", texto: enlaceDelCupo, marcador: "0", teclado: .numberPad, sobreHueco: true)
            }
            if let error {
                Text(error)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.bad)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(V4Espacio.s4)
    }
}

// MARK: Artistas y más fechas

@MainActor
struct V4AdminBorradorExtras: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    @State private var nuevoArtista: String = ""

    private var puedeAgregarArtista: Bool {
        !nuevoArtista.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func agregarArtista() {
        if !puedeAgregarArtista { return }
        modelo.agregarArtista(nuevoArtista)
        nuevoArtista = ""
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let mostrar: Bool = modelo.mostrarFaltas
        V4AdminCrearTarjeta(titulo: "Artistas y más fechas (opcional)") {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4AdminEtiquetaDeCampo(titulo: "Artistas", origen: V4AdminCrearLogica.origen(b, ["artists"]))
                if !b.artistas.isEmpty {
                    AdminFlujoChips(espacio: V4Espacio.s2) {
                        ForEach(b.artistas, id: \.self) { (nombre: String) in
                            V4AdminChipQuitable(texto: nombre) { modelo.quitarArtista(nombre) }
                        }
                    }
                }
            }
            V4AdminCampoTexto(
                titulo: "Agregar artista", texto: $nuevoArtista, mayusculas: .words, alAceptar: { agregarArtista() })
            V4AdminBotonConGlifo(titulo: "Agregar", glifo: "plus", estilo: .tonal) {
                agregarArtista()
            }
            .disabled(!puedeAgregarArtista)
            .opacity(puedeAgregarArtista ? 1 : 0.5)

            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text("Otras funciones")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
                Text("El mismo evento en otro día u otra hora.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ForEach(b.funciones) { (f: AdminEvFuncionBorrador) in
                let posicion: Int = b.funciones.firstIndex(where: { (x: AdminEvFuncionBorrador) -> Bool in x.id == f.id }) ?? 0
                let errorDeLaFuncion: String? = AdminEvCrearReglas.mensajeDe(
                    faltas, campo: .funciones, indice: posicion, mostrar: mostrar)
                V4AdminFilaDeFuncion(modelo: modelo, funcionId: f.id, numero: posicion + 2, error: errorDeLaFuncion)
            }
            if b.funciones.count < AdminEvRevision.maximoDeFunciones {
                V4AdminBotonConGlifo(titulo: "Agregar otra función", glifo: "calendar-plus", peso: .relleno, estilo: .tonal) {
                    modelo.agregarFuncion()
                }
            }
            fases(b.fases, c)
        }
    }

    /// Las fases de venta que la IA leyó del cartel: se crean con el evento; aquí solo se pueden quitar.
    @ViewBuilder private func fases(_ lista: [AdminEvFaseBorrador], _ c: V4Colores) -> some View {
        if !lista.isEmpty {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                Text("Fases de venta que leyó la IA")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
                ForEach(lista) { (f: AdminEvFaseBorrador) in
                    filaDeFase(f, c)
                }
                Text("Las fases se crean con el evento; después se ajustan en «Fases de venta».")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func filaDeFase(_ f: AdminEvFaseBorrador, _ c: V4Colores) -> some View {
        let nombre: String = f.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        let titulo: String = (nombre.isEmpty ? "Fase" : nombre) + " · " + AdminEvFases.etiquetaDeTipo(f.tipo)
        let cuando: String = AdminEvCrearReglas.cuandoDeLaFase(f)
        return HStack(spacing: V4Espacio.s2) {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                if !cuando.isEmpty {
                    Text(cuando)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            V4AdminBotonIcono(glifo: "trash", etiqueta: nombre.isEmpty ? "Quitar la fase" : "Quitar la fase \(nombre)") {
                modelo.quitarFase(f.id)
            }
        }
        .padding(.leading, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s1)
        .background(c.bg, in: RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
    }
}

/// Otra función del mismo evento: su día y hora, sus puertas y su recinto.
@MainActor
struct V4AdminFilaDeFuncion: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    let funcionId: UUID
    let numero: Int
    let error: String?

    private var recintoDeLaFuncion: AdminEvRecinto? {
        let f: AdminEvFuncionBorrador? = modelo.borrador.funciones.first(where: { (x: AdminEvFuncionBorrador) -> Bool in x.id == funcionId })
        let id: String = f?.recintoId ?? ""
        return modelo.recintos.first(where: { (r: AdminEvRecinto) -> Bool in r.id == id })
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let zona: String? = recintoDeLaFuncion?.zonaHoraria ?? modelo.recintoElegido?.zonaHoraria
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(spacing: V4Espacio.s2) {
                Text("Función \(numero)")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(.isHeader)
                V4AdminBotonIcono(glifo: "trash", etiqueta: "Quitar la función \(numero)", peligro: true) {
                    modelo.quitarFuncion(funcionId)
                }
            }
            V4AdminCampoFecha(
                titulo: "Empieza", texto: modelo.enlaceDeFuncion(funcionId, \.inicio, siFalta: ""), zonaId: zona,
                sobreHueco: true)
            V4AdminCampoFecha(
                titulo: "Abren puertas", texto: modelo.enlaceDeFuncion(funcionId, \.puertas, siFalta: ""),
                zonaId: zona, opcional: true, marcador: "Sin definir", sobreHueco: true)
            V4AdminCampoRecinto(
                titulo: "Recinto", recintos: modelo.recintos, seleccion: modelo.enlaceDelRecintoDeFuncion(funcionId),
                sobreHueco: true)
            if let error {
                Text(error)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.bad)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(V4Espacio.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(c.bg, in: forma)
        .overlay(forma.strokeBorder(error == nil ? c.line : c.bad, lineWidth: error == nil ? 1 : 2))
    }
}

// MARK: Así queda

/// El último paso a mano: lo que se va a crear, de un vistazo (título, cuándo y dónde, zonas con su precio y el cupo total).
@MainActor
struct V4AdminBorradorResumen: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo

    var body: some View {
        let c: V4Colores = piel.v4
        let b: AdminEvBorrador = modelo.borrador
        let nombreDelEvento: String = b.titulo.trimmingCharacters(in: .whitespacesAndNewlines)
        let partes: [String] = [AdminEvCategorias.etiqueta(b.categoria), AdminEvFecha.etiqueta(b.inicio)]
        let linea: String = partes.filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
        let recinto: String = modelo.recintoElegido?.nombre ?? "Sin recinto"
        V4Tarjeta(relleno: V4Espacio.s5) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text("Así queda")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                    Text(nombreDelEvento.isEmpty ? "Sin título" : nombreDelEvento)
                        .v4(.seccion)
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if !linea.isEmpty {
                        V4Renglones(linea: linea)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text(recinto)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Rectangle().fill(c.line).frame(height: 1)
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    ForEach(Array(renglones(b).enumerated()), id: \.element.id) { par in
                        filaDeZona(par.offset, par.element, c)
                    }
                }
                Rectangle().fill(c.line).frame(height: 1)
                HStack(alignment: .firstTextBaseline) {
                    Text("Cupo total")
                        .v4(.seccion)
                        .foregroundStyle(c.tx)
                    Spacer(minLength: V4Espacio.s2)
                    if V4AdminCrearLogica.hayZonaSinCupo(b.zonas) {
                        // Un total a medias engaña, y un «0» parece un dato: se dice lo que falta.
                        Text(V4AdminCrearLogica.faltaElCupo)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.warn)
                            .multilineTextAlignment(.trailing)
                            .fixedSize(horizontal: false, vertical: true)
                    } else {
                        Text(Formato.entero(b.cupoTotal))
                            .v4(.cifraM)
                            .foregroundStyle(c.tx)
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    /// Con el plano del recinto, las secciones de una misma gradería y precio van en un renglón.
    private func renglones(_ b: AdminEvBorrador) -> [AdminEvZonaBorrador] {
        if !b.preciosPorPlano { return b.zonas }
        return AdminEvPreciosPorZona.grupos(b.zonas, separadas: false).map { (g: AdminEvGrupoDePrecio) -> AdminEvZonaBorrador in
            AdminEvZonaBorrador(id: b.zonas[g.indices[0]].id, nombre: g.etiqueta, precio: g.precio, cupo: g.lugares)
        }
    }

    private func filaDeZona(_ i: Int, _ z: AdminEvZonaBorrador, _ c: V4Colores) -> some View {
        let nombre: String = z.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        let precio: String = z.precio > 0 ? Formato.pesos(z.precio) : "Sin precio"
        let cupo: String = z.cupo.flatMap { (n: Int) -> String? in n > 0 ? Formato.entero(n) : nil } ?? "sin cupo"
        return HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
            Circle()
                .fill(V4AdminCrearLogica.colorDeZona(i))
                .frame(width: 14, height: 14)
                .accessibilityHidden(true)
            Text(nombre.isEmpty ? "Zona sin nombre" : nombre)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: V4Espacio.s1) {
                Text(precio).v4(.cifraS).foregroundStyle(c.tx)
                Text("· " + cupo).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.8)
        }
        .accessibilityElement(children: .combine)
    }
}
