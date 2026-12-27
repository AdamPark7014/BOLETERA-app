import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

// Administración v4 · armar el mapa de un recinto (láminas 124 a 129): elegir cómo (plano, descripción o plantilla), leer el plano
// con su aforo, describirla con texto o voz, esperar a que la IA lea y, si falla, decir qué hacer. Solo es presentación: el trabajo
// lo hace `RecintoEditorModelo` (`leerPlano`, `crearDescribiendo`, `crearConPlantilla`); al llegar la propuesta, la pantalla se
// cierra y el plano la enseña para usarla o descartarla.

struct V4AdminRecintoCrear: View {
    enum Paso: Equatable {
        case elegir
        case plano
        case describir
        case plantilla
        case leyendo
        case error
    }

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.accessibilityReduceMotion) private var reducirMovimiento

    let recinto: RecintoResumen
    @Bindable var modelo: RecintoEditorModelo
    var metodoInicial: MetodoCreacion? = nil
    let alTerminar: () -> Void

    @State private var paso: Paso = .elegir
    @State private var pasoPrevio: Paso = .elegir
    @State private var metodoEnCurso: MetodoCreacion = .plano
    @State private var plantilla: PlantillaRecinto = .arena
    @State private var capacidad = String(PlantillaRecinto.arena.capacidadSugerida)
    @State private var descripcion = ""
    @State private var dictado = DictadoVoz()
    @State private var dictandoNotas = false
    @State private var plano: PlanoListo?
    @State private var preparando = false
    @State private var errorPlano: String?
    @State private var capacidadPlano = ""
    @State private var notas = ""
    @State private var camara = false
    @State private var elegirArchivo = false
    @State private var foto: PhotosPickerItem?
    @State private var textoError = ""
    @State private var vioTrabajo = false
    @State private var confirmaReemplazo = false
    @State private var inicioLectura = Date()
    @State private var subir = 0

    private static let maxDescripcion = 1500
    private static let ejemplos: [String] = [
        "Teatro de 800 lugares con platea, balcón y dos palcos laterales",
        "Arena para 5,000 con pista al centro y gradas alrededor",
        "Festival al aire libre de 3,000 personas de pie con zona VIP",
    ]

    private var metodos: [MetodoCreacion] { modelo.puedeUsarIA ? MetodoCreacion.allCases : [.plantilla] }
    private var descripcionLimpia: String { descripcion.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        V4AdminCrearMarco(
            titulo: titulo, subtitulo: subtitulo, senalDeSubir: subir, bloqueado: preparando, hayPie: hayPie, alAtras: { atras() }
        ) { (ancho: Bool) in
            cuerpo(ancho)
        } pie: {
            piePaso
        }
        .toolbar(.hidden, for: .navigationBar)
        .onAppear { alAparecer() }
        .onDisappear { dictado.parar() }
        .onChange(of: modelo.trabajo) { _, nuevo in alCambiarTrabajo(nuevo) }
        .onChange(of: paso) { _, _ in subir += 1 }
        .confirmationDialog("¿Reemplazar el mapa?", isPresented: $confirmaReemplazo, titleVisibility: .visible) {
            Button("Reemplazar", role: .destructive) { lanzar() }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text("Vas a armar un mapa nuevo en lugar del que tiene el recinto. Primero lo verás como propuesta y decides si lo aplicas.")
        }
        .fullScreenCover(isPresented: $camara) {
            EscanerPlanoView(
                alTerminar: { (imagen: UIImage?) in
                    camara = false
                    if let imagen { preparar { try await PreparadorPlano.desdeEscaneo(imagen) } }
                    else { errorPlano = "No se pudo escanear. Inténtalo otra vez con buena luz." }
                },
                alCancelar: { camara = false }
            )
            .ignoresSafeArea()
        }
        .fileImporter(isPresented: $elegirArchivo, allowedContentTypes: [.pdf, .image]) { (resultado: Result<URL, Error>) in
            switch resultado {
            case .success(let url): preparar { try await PreparadorPlano.desdeArchivo(url) }
            case .failure: errorPlano = ErrorPlano.noSePudoLeer.errorDescription
            }
        }
        .onChange(of: foto) { _, nueva in
            guard let nueva else { return }
            preparar {
                guard let datos = try await nueva.loadTransferable(type: Data.self) else { throw ErrorPlano.noSePudoLeer }
                return try await PreparadorPlano.desdeDatosDeFoto(datos, nombre: "Foto del plano")
            }
            foto = nil
        }
    }

    // MARK: Encabezado

    private var titulo: String {
        switch paso {
        case .elegir: return "Crear el mapa"
        case .plano: return "Desde un plano"
        case .describir: return "Describe la sala"
        case .plantilla: return "Desde una plantilla"
        case .leyendo, .error:
            switch metodoEnCurso {
            case .plano: return "Desde un plano"
            case .describir: return "Describe la sala"
            case .plantilla: return "Desde una plantilla"
            }
        }
    }

    private var subtitulo: String {
        switch paso {
        case .elegir: return recinto.nombre
        case .plano: return "Foto, captura o PDF del recinto"
        case .describir: return ""
        case .plantilla: return "Arena, teatro, estadio o festival"
        case .leyendo, .error:
            switch metodoEnCurso {
            case .plano: return "Foto, captura o PDF del recinto"
            case .describir: return ""
            case .plantilla: return "Arena, teatro, estadio o festival"
            }
        }
    }

    private var hayPie: Bool {
        switch paso {
        case .elegir, .leyendo: return false
        case .plano: return plano != nil
        case .describir, .plantilla, .error: return true
        }
    }

    private func atras() {
        dictado.parar()
        switch paso {
        case .elegir:
            cerrar()
        case .plano, .describir, .plantilla:
            if metodoInicial != nil { cerrar() } else { paso = .elegir }
        case .leyendo:
            modelo.cancelarTrabajo()
        case .error:
            paso = pasoPrevio
        }
    }

    private func alAparecer() {
        guard let m = metodoInicial, paso == .elegir else { return }
        switch m {
        case .plano: paso = .plano
        case .describir: paso = .describir
        case .plantilla: paso = .plantilla
        }
    }

    // MARK: Cuerpo

    @ViewBuilder private func cuerpo(_ ancho: Bool) -> some View {
        switch paso {
        case .elegir: pasoElegir(ancho)
        case .plano: pasoPlano(ancho)
        case .describir: pasoDescribir
        case .plantilla: pasoPlantilla
        case .leyendo: pasoLeyendo
        case .error: pasoError
        }
    }

    // MARK: 124 · Elegir

    private func pasoElegir(_ ancho: Bool) -> some View {
        let c: V4Colores = piel.v4
        let disposicion: AnyLayout = ancho
            ? AnyLayout(HStackLayout(alignment: .top, spacing: V4Espacio.s4))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s4))
        let intro: String = modelo.tieneMapa
            ? "Esto reemplaza el mapa que tiene ahora. Primero lo verás como propuesta y decides si lo aplicas."
            : "Este recinto todavía no tiene mapa. Elige cómo armarlo: después lo ajustas con la IA."
        return VStack(alignment: .leading, spacing: V4Espacio.s4) {
            Text(intro).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2).fixedSize(horizontal: false, vertical: true)
            if modelo.puedeUsarIA {
                disposicion {
                    V4RecOpcion(
                        glifo: "camera", color: V4Modulos.azul, titulo: "Foto o PDF de un plano",
                        detalle: "La IA lee las zonas del dibujo"
                    ) { paso = .plano }
                    V4RecOpcion(
                        glifo: "sparkle", color: V4Modulos.violeta, titulo: "Descríbela con IA",
                        detalle: "Escribe o dicta cómo es la sala"
                    ) { paso = .describir }
                }
            }
            // A lo ancho y con las cuatro en un renglón: en un tercio de iPad decían «Teat…» y «Fest…».
            tarjetaDePlantillas(ancho)
        }
    }

    private func tarjetaDePlantillas(_ ancho: Bool) -> some View {
        let c: V4Colores = piel.v4
        return V4Tarjeta(relleno: V4Espacio.s4) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack(spacing: V4Espacio.s4) {
                    V4RecTile(glifo: "squares-four", color: V4Modulos.turquesa, lado: 56)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Desde una plantilla").font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                        Text("Arena, teatro, estadio o festival").font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                    }
                    Spacer(minLength: 0)
                }
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: V4Espacio.s2), count: ancho ? 4 : 2), spacing: V4Espacio.s2) {
                    ForEach(PlantillaRecinto.allCases) { (p: PlantillaRecinto) in
                        Button {
                            Haptica.toque(.light)
                            plantilla = p
                            capacidad = String(p.capacidadSugerida)
                            paso = .plantilla
                        } label: {
                            HStack(spacing: V4Espacio.s2) {
                                V4Glifo(glifoDe(p), .relleno, tam: 20).foregroundStyle(c.goldText)
                                Text(p.titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(1)
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, V4Espacio.s3)
                            .frame(maxWidth: .infinity, minHeight: 52)
                            .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.bg2))
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(V4EstiloPulsado())
                        .accessibilityLabel("\(p.titulo). \(p.detalle)")
                    }
                }
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func glifoDe(_ p: PlantillaRecinto) -> String {
        switch p {
        case .arena: return "microphone-stage"
        case .theater: return "mask-happy"
        case .stadium: return "soccer-ball"
        case .festival: return "tent"
        }
    }

    // MARK: 125 · Desde un plano

    @ViewBuilder private func pasoPlano(_ ancho: Bool) -> some View {
        if let plano {
            let disposicion: AnyLayout = ancho
                ? AnyLayout(HStackLayout(alignment: .top, spacing: V4Espacio.s5))
                : AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s4))
            disposicion {
                tarjetaDelPlano(plano)
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    V4AdminCampoTexto(
                        titulo: "¿Cuántos lugares tiene?", texto: $capacidadPlano, marcador: "450",
                        error: V4RecLogica.errorDeAforo(capacidadPlano),
                        ayuda: "De \(LimitesRecinto.minLugares) a \(MotorMapa.numero(LimitesRecinto.maxLugares)). El mapa queda con este aforo exacto.",
                        teclado: .numberPad)
                    V4AdminCampoLargo(
                        titulo: "Notas para la IA (opcional)", texto: $notas, marcador: "Las gradas del fondo son de pie",
                        lineasMinimas: 3, lineasMaximas: 5, maximoDeLetras: 500
                    )
                    .overlay(alignment: .bottomTrailing) { botonMicrofono(paraNotas: true).padding(V4Espacio.s3) }
                    avisoDeDictado
                }
                .frame(maxWidth: .infinity)
            }
        } else {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                Text("Una foto derecha y con buena luz funciona mejor. Si el plano es largo, toma solo la parte con los asientos.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(piel.v4.tx2)
                if preparando {
                    HStack(spacing: V4Espacio.s3) {
                        ProgressView().tint(V4Oro.c600)
                        Text("Preparando el plano…").font(V4Rol.cuerpo.font).foregroundStyle(piel.v4.tx2)
                    }
                    .frame(minHeight: 72)
                } else {
                    if EscanerPlanoView.disponible {
                        V4RecOpcion(glifo: "camera", color: V4Modulos.azul, titulo: "Escanear con la cámara", detalle: "Encuadra y endereza la hoja sola") {
                            camara = true
                        }
                    }
                    PhotosPicker(selection: $foto, matching: .images) {
                        V4RecOpcionVista(glifo: "image", color: V4Modulos.violeta, titulo: "Elegir de Fotos", detalle: "Una foto que ya tienes")
                    }
                    .buttonStyle(V4EstiloPulsado())
                    V4RecOpcion(glifo: "file-text", color: V4Modulos.turquesa, titulo: "Elegir un archivo", detalle: "PDF o imagen desde Archivos") {
                        elegirArchivo = true
                    }
                }
                if let errorPlano { V4AdminAvisoCaja(lineas: [errorPlano], tono: .malo) }
            }
        }
    }

    private func tarjetaDelPlano(_ p: PlanoListo) -> some View {
        let c: V4Colores = piel.v4
        return V4Tarjeta(relleno: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                Image(uiImage: p.vista)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: 260)
                    .background(c.bg2)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
                    .accessibilityLabel("Vista del plano elegido")
                HStack(spacing: V4Espacio.s3) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(p.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(1)
                        Text("\(p.esPDF ? "PDF" : "Imagen") · \(p.megas) MB").font(V4Rol.meta.font).foregroundStyle(c.tx2)
                    }
                    Spacer(minLength: 0)
                    V4AdminBotonTexto(titulo: "Quitar", glifo: "trash", peligro: true) {
                        plano = nil
                        capacidadPlano = ""
                    }
                }
            }
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: 126 · Descríbela

    private var pasoDescribir: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s4) {
            V4AdminCampoLargo(
                titulo: "Cuenta cómo es la sala", texto: $descripcion,
                marcador: "El tipo de sala, cuántos lugares, las zonas y sus nombres.",
                lineasMinimas: 6, lineasMaximas: 10, maximoDeLetras: Self.maxDescripcion
            )
            .overlay(alignment: .bottomTrailing) { botonMicrofono(paraNotas: false).padding(V4Espacio.s3) }
            avisoDeDictado
            Text("Ejemplos").font(V4Rol.etiqueta.font).foregroundStyle(c.tx3)
            VStack(spacing: V4Espacio.s2) {
                ForEach(Self.ejemplos, id: \.self) { (e: String) in
                    Button {
                        Haptica.toque(.light)
                        descripcion = e
                    } label: {
                        Text(e)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                            .padding(.horizontal, V4Espacio.s4)
                            .background(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(c.card))
                            .overlay(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).stroke(c.line, lineWidth: 1))
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                    .accessibilityHint("Usa este ejemplo como descripción")
                }
            }
        }
    }

    private func botonMicrofono(paraNotas: Bool) -> some View {
        let activo: Bool = dictado.escuchando && dictandoNotas == paraNotas
        return V4BotonRedondo(
            glifo: "microphone", etiqueta: activo ? "Dejar de dictar" : "Dictar con la voz", peso: activo ? .relleno : .regular,
            lado: 48, activo: activo
        ) { alternarDictado(paraNotas: paraNotas) }
    }

    @ViewBuilder private var avisoDeDictado: some View {
        switch dictado.estado {
        case .escuchando:
            HStack(spacing: V4Espacio.s2) {
                Circle().fill(piel.v4.bad).frame(width: 8, height: 8)
                Text("Escuchando… toca el micrófono para terminar").font(V4Rol.meta.font).foregroundStyle(piel.v4.tx2)
            }
            .accessibilityElement(children: .combine)
        case .sinPermiso(let t), .noDisponible(let t):
            V4AdminAvisoCaja(lineas: [t], tono: .aviso)
        case .inactivo:
            EmptyView()
        }
    }

    private func alternarDictado(paraNotas: Bool) {
        if dictado.escuchando {
            dictado.parar()
            return
        }
        dictado.olvidarAviso()
        dictandoNotas = paraNotas
        let base: String = (paraNotas ? notas : descripcion).trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            await dictado.empezar { (texto: String) in
                let junto: String = base.isEmpty ? texto : base + " " + texto
                if paraNotas {
                    notas = String(junto.prefix(500))
                } else {
                    descripcion = String(junto.prefix(Self.maxDescripcion))
                }
            }
        }
    }

    // MARK: Plantilla

    private var pasoPlantilla: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s4) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: V4Espacio.s3), GridItem(.flexible(), spacing: V4Espacio.s3)], spacing: V4Espacio.s3) {
                ForEach(PlantillaRecinto.allCases) { (p: PlantillaRecinto) in
                    let elegida: Bool = p == plantilla
                    Button {
                        Haptica.toque(.light)
                        plantilla = p
                        capacidad = String(p.capacidadSugerida)
                    } label: {
                        VStack(alignment: .leading, spacing: V4Espacio.s2) {
                            V4Glifo(glifoDe(p), .relleno, tam: 28).foregroundStyle(elegida ? c.onInk : c.goldText)
                            Text(p.titulo).font(V4Rol.fuerte.font).foregroundStyle(elegida ? c.onInk : c.tx)
                            Text(p.detalle)
                                .font(V4Rol.meta.font)
                                .foregroundStyle(elegida ? c.onInk.opacity(0.8) : c.tx2)
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(V4Espacio.s4)
                        .frame(maxWidth: .infinity, minHeight: 128, alignment: .topLeading)
                        .background(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(elegida ? c.ink : c.card))
                        .overlay(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).stroke(elegida ? Color.clear : c.line, lineWidth: 1))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
                    .accessibilityLabel("\(p.titulo). \(p.detalle)")
                    .accessibilityAddTraits(elegida ? .isSelected : [])
                }
            }
            V4AdminCampoTexto(
                titulo: "¿Cuántos lugares tiene?", texto: $capacidad, marcador: "8000", error: V4RecLogica.errorDeAforo(capacidad),
                ayuda: "De \(LimitesRecinto.minLugares) a \(MotorMapa.numero(LimitesRecinto.maxLugares)). Lo puedes ajustar después.",
                teclado: .numberPad)
        }
    }

    // MARK: 127 · Leyendo

    private var pasoLeyendo: some View {
        let c: V4Colores = piel.v4
        let inicio: Date = modelo.trabajo?.inicio ?? inicioLectura
        return VStack(spacing: V4Espacio.s4) {
            imagenQueSeLee
            VStack(spacing: V4Espacio.s2) {
                Text(tituloDeLectura).v4(.seccion).foregroundStyle(c.tx).multilineTextAlignment(.center)
                Text(detalleDeLectura).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2).multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            TimelineView(.periodic(from: inicio, by: 0.5)) { contexto in
                let seg: Double = max(0, contexto.date.timeIntervalSince(inicio))
                VStack(spacing: V4Espacio.s2) {
                    Text("\(Int(seg)) s").font(V4Rol.etiqueta.font).monospacedDigit().foregroundStyle(c.tx3)
                    barraDeProgreso(1 - exp(-seg / 22))
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(tituloDeLectura). \(detalleDeLectura)")
            V4AdminBotonTexto(titulo: "Cancelar") { modelo.cancelarTrabajo() }
        }
        .frame(maxWidth: .infinity)
    }

    private var tituloDeLectura: String {
        switch metodoEnCurso {
        case .plano: return "Leyendo el plano"
        case .describir: return "Entendiendo tu descripción"
        case .plantilla: return "Armando el mapa de \(plantilla.titulo.lowercased())"
        }
    }

    private var detalleDeLectura: String {
        switch metodoEnCurso {
        case .plano: return "Tarda unos 30 segundos. La IA identifica el escenario y las zonas, y el motor dibuja los lugares."
        case .describir: return "Tarda unos 20 segundos. Lo que ves después es una propuesta: no cambia nada hasta que la uses."
        case .plantilla: return "Tarda unos segundos. Se dibujan las zonas y los \(capacidad.isEmpty ? "" : "\(capacidad) ")lugares."
        }
    }

    @ViewBuilder private var imagenQueSeLee: some View {
        let c: V4Colores = piel.v4
        if metodoEnCurso == .plano, let plano {
            ZStack {
                Image(uiImage: plano.vista).resizable().scaledToFit().frame(maxWidth: .infinity)
                TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: reducirMovimiento)) { contexto in
                    GeometryReader { (geo: GeometryProxy) in
                        let t: Double = contexto.date.timeIntervalSinceReferenceDate
                        let fraccion: CGFloat = reducirMovimiento ? 0.5 : CGFloat((sin(t * 1.4) + 1) / 2)
                        LinearGradient(
                            colors: [V4Oro.c500.opacity(0), V4Oro.c500.opacity(0.55), V4Oro.c500.opacity(0)],
                            startPoint: .top, endPoint: .bottom)
                            .frame(height: 56)
                            .offset(y: fraccion * (geo.size.height - 56))
                    }
                }
                .allowsHitTesting(false)
            }
            .frame(maxHeight: 360)
            .background(c.bg2)
            .clipShape(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous).stroke(c.line, lineWidth: 1))
            .accessibilityHidden(true)
        } else {
            V4RecTile(glifo: metodoEnCurso == .plantilla ? "squares-four" : "sparkle", color: metodoEnCurso == .plantilla ? V4Modulos.turquesa : V4Modulos.violeta, lado: 96)
                .padding(.vertical, V4Espacio.s6)
        }
    }

    private func barraDeProgreso(_ fraccion: Double) -> some View {
        let c: V4Colores = piel.v4
        return GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .leading) {
                Capsule().fill(c.bg2)
                Capsule()
                    .fill(LinearGradient(colors: [V4Oro.c400, V4Oro.c600], startPoint: .leading, endPoint: .trailing))
                    .frame(width: max(8, geo.size.width * CGFloat(min(max(fraccion, 0), 1))))
            }
        }
        .frame(height: 8)
        .accessibilityHidden(true)
    }

    // MARK: 129 · Error

    private var pasoError: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if metodoEnCurso == .plano, let plano {
                Image(uiImage: plano.vista)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: 280)
                    .blur(radius: 9)
                    .opacity(0.8)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous))
                    .accessibilityHidden(true)
            }
            V4AdminAvisoCaja(lineas: lineasDelError, tono: .malo, titulo: tituloDelError)
            if !textoError.isEmpty && metodoEnCurso != .plantilla {
                Text(textoError).font(V4Rol.meta.font).foregroundStyle(c.tx3).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var tituloDelError: String {
        switch metodoEnCurso {
        case .plano: return "No pudimos leer las zonas del plano."
        case .describir: return "No pudimos armar el mapa con esa descripción."
        case .plantilla: return "No pudimos armar el mapa de la plantilla."
        }
    }

    private var lineasDelError: [String] {
        switch metodoEnCurso {
        case .plano: return ["Prueba con una foto más clara o cuéntanos cómo es la sala."]
        case .describir: return ["Prueba con otras palabras: tipo de sala, cuántos lugares y qué zonas tiene."]
        case .plantilla: return [textoError.isEmpty ? "Inténtalo otra vez en un momento." : textoError]
        }
    }

    // MARK: Pie

    @ViewBuilder private var piePaso: some View {
        switch paso {
        case .plano:
            V4AdminBotonConGlifo(titulo: "Leer el plano", glifo: "sparkle", peso: .relleno) { pedir() }
                .disabled(!puedeLeerPlano)
        case .describir:
            V4AdminBotonConGlifo(titulo: "Crear con IA", glifo: "sparkle", peso: .relleno) { pedir() }
                .disabled(descripcionLimpia.count < 10)
        case .plantilla:
            V4AdminBotonConGlifo(titulo: "Crear mapa de \(plantilla.titulo.lowercased())", glifo: "map-trifold", peso: .relleno) { pedir() }
                .disabled(!puedeCrearPlantilla)
        case .error:
            piesDelError
        case .elegir, .leyendo:
            EmptyView()
        }
    }

    @ViewBuilder private var piesDelError: some View {
        switch metodoEnCurso {
        case .plano:
            V4AdminBotonConGlifo(titulo: "Elegir otra foto", glifo: "camera", peso: .relleno) {
                plano = nil
                capacidadPlano = ""
                paso = .plano
            }
            if modelo.puedeUsarIA {
                V4AdminBotonConGlifo(titulo: "Descríbela con IA", glifo: "sparkle", peso: .relleno, estilo: .tonal) { paso = .describir }
            }
        case .describir:
            V4AdminBotonConGlifo(titulo: "Cambiar la descripción", glifo: "note-pencil", peso: .relleno) { paso = .describir }
            V4AdminBotonConGlifo(titulo: "Usar una plantilla", glifo: "squares-four", peso: .relleno, estilo: .tonal) { paso = .plantilla }
        case .plantilla:
            V4AdminBotonConGlifo(titulo: "Probar otra vez", glifo: "arrows-clockwise", peso: .regular) { paso = .plantilla }
        }
    }

    private var puedeLeerPlano: Bool {
        guard plano != nil, !preparando, let n = V4RecLogica.entero(capacidadPlano) else { return false }
        return LimitesRecinto.capacidadValida(n)
    }

    private var puedeCrearPlantilla: Bool {
        guard let n = V4RecLogica.entero(capacidad) else { return false }
        return LimitesRecinto.capacidadValida(n)
    }

    // MARK: Acciones

    private func preparar(_ trabajo: @escaping () async throws -> PlanoListo) {
        preparando = true
        errorPlano = nil
        Task {
            do {
                plano = try await trabajo()
            } catch {
                errorPlano = (error as? LocalizedError)?.errorDescription ?? ErrorPlano.noSePudoLeer.errorDescription
            }
            preparando = false
        }
    }

    private func pedir() {
        dictado.parar()
        if modelo.tieneMapa && paso != .plano { confirmaReemplazo = true } else { lanzar() }
    }

    private func lanzar() {
        let desde: Paso = paso
        switch desde {
        case .plano:
            guard let p = plano, let n = V4RecLogica.entero(capacidadPlano) else { return }
            metodoEnCurso = .plano
            modelo.leerPlano(p, capacidad: n, notas: String(notas.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500)))
        case .describir:
            metodoEnCurso = .describir
            modelo.crearDescribiendo(descripcionLimpia)
        case .plantilla:
            guard let n = V4RecLogica.entero(capacidad) else { return }
            metodoEnCurso = .plantilla
            modelo.crearConPlantilla(plantilla, capacidad: n)
        default:
            return
        }
        pasoPrevio = desde
        vioTrabajo = false
        inicioLectura = Date()
        paso = .leyendo
        // Si el editor ya estaba ocupado y no tomó el pedido, no se queda esperando.
        Task {
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            if paso == .leyendo && !vioTrabajo && modelo.trabajo == nil { paso = pasoPrevio }
        }
    }

    private func alCambiarTrabajo(_ nuevo: TrabajoMapa?) {
        guard paso == .leyendo else { return }
        if nuevo != nil {
            vioTrabajo = true
            return
        }
        guard vioTrabajo else { return }
        vioTrabajo = false
        resolver()
    }

    /// El trabajo terminó: con propuesta (o mapa ya guardado) se pasa al plano; con error se dice aquí; si se canceló, se vuelve.
    private func resolver() {
        if modelo.propuesta != nil {
            alTerminar()
            return
        }
        if let m = modelo.mensaje {
            if m.tipo == .error {
                textoError = m.detalle ?? m.titulo
                modelo.mensaje = nil
                paso = .error
            } else {
                alTerminar()
            }
            return
        }
        paso = pasoPrevio
    }
}

// MARK: Una opción grande

/// Una opción de la pantalla de elegir: tile de color con volumen, título y una línea; toda la tarjeta se toca.
struct V4RecOpcion: View {
    let glifo: String
    let color: Color
    let titulo: String
    let detalle: String
    let accion: () -> Void

    var body: some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            V4RecOpcionVista(glifo: glifo, color: color, titulo: titulo, detalle: detalle)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityLabel("\(titulo). \(detalle)")
    }
}

struct V4RecOpcionVista: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let color: Color
    let titulo: String
    let detalle: String

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: V4Espacio.s4) {
            V4RecTile(glifo: glifo, color: color, lado: 56)
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx).multilineTextAlignment(.leading)
                Text(detalle).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2).multilineTextAlignment(.leading)
            }
            Spacer(minLength: 0)
            V4Glifo("caret-right", .regular, tam: 18).foregroundStyle(c.tx3).accessibilityHidden(true)
        }
        .padding(V4Espacio.s4)
        .frame(maxWidth: .infinity, minHeight: 88, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(c.card).v4Sombra(1, radio: V4Radio.lg, c)
        }
        .overlay(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).stroke(c.line, lineWidth: 1))
        .contentShape(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
    }
}
